// The first fight (docs/wizards.md): is the other wizard there, does it fight by its rules, and does
// it leave everything else alone. Sixteen rows, fifteen judged and the cost printed.
//   node tools/duel-check.mjs [--control idle | --control nodamage] [--rules-only] [--root checkout]
// A control breaks one thing and runs only the rows that must then fail: with `idle` the rival never
// flies at you (rows 2, 3, 4), with `nodamage` no blow costs anything (rows 3, 4, 5, 6, 7). Under a
// control this exits 0 only if every one of those rows fails.
// The animals are held off through life.mercy (until then nothing hunts the traveller), so that
// nothing but the other wizard ends a fight. No rule of the duel is touched.
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const at = process.argv.indexOf('--control');
const control = at > 0 ? process.argv[at + 1] : null;
const BREAKS = { idle: [2, 3, 4], nodamage: [3, 4, 5, 6, 7] };
if (control && !BREAKS[control]) throw new Error(`no such control: ${control}`);
const wanted = (...rows) => !control || rows.some((n) => BREAKS[control].includes(n));
const GAME = 'index.html?seed=42&paused=1&quality=1&compass=0&mode=fly&hunt=a';
// Where every fight here starts. It is where seed 42 woke when these rows and their numbers were
// settled, and the bird is put there after the page is up, so that the rows go on judging the fight
// and not wherever the game has since chosen to wake. (The address's at= would not do: it moves the
// survey that lays the whole land out, and the wonders with it.)
const START = { x: 2169.5678925397833, y: 62, z: 2738.9680027786235, yaw: -2.9075431984873896 };
// In the page: put the bird at START, and say where the game itself had woken it.
function pin(START) {
  const flight = window.__fernweh.debug.flight, s = flight.state;
  const woke = { x: s.pos[0], y: s.pos[1], z: s.pos[2], yaw: s.yaw };
  flight.place(START);
  return woke;
}
// Not a row: a moved start is no fault of the fight. It is said once, so that nobody takes these
// numbers for the game's own first minute.
const place = (p) => `x ${p.x.toFixed(1)}, y ${p.y.toFixed(1)}, z ${p.z.toFixed(1)}, yaw ${p.yaw.toFixed(3)}`;
let noted = false;
function note(woke) {
  if (noted) return;
  noted = true;
  const same = ['x', 'y', 'z', 'yaw'].every((k) => woke[k] === START[k]);
  console.log(same
    ? `note      every fight starts from the pinned place (${place(START)}), and the game still wakes there`
    : `note      every fight starts from the pinned place (${place(START)}), but the game no longer wakes there: it wakes ${Math.hypot(woke.x - START.x, woke.y - START.y, woke.z - START.z).toFixed(1)} m away (${place(woke)}). These rows judge the fight from the old place, not from the game's own start`);
}

// In the page: what the rows share. One tick is 1/120 s, and every loop over ticks runs here.
function kit(control) {
  const F = window.__fernweh, D = F.hunt.duel, land = F.debug.land, traveller = F.debug.traveller;
  F.debug.living.life.mercy = 1e9;
  if (control === 'nodamage') Object.assign(D.tune, { base: 0, perSpeed: 0, min: 0, max: 0 });
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const apart = () => dist(D.wizards[0].pos, D.wizards[1].pos);
  // The ground or the sea, whichever is on top: never lower than land.heightAt.
  const above = (p) => p[1] - land.surfaceAt(p[0], p[2]);
  const over = ['won', 'lost', 'draw'];

  window.J = {
    tune: () => ({ ...D.tune }),
    fetched: () => performance.getEntriesByType('resource').filter((r) => /duel[^/]*\.js$/.test(r.name.split('?')[0])).length,

    // Row 1: from a flying bird to a fight.
    start() {
      const bird = traveller.form === 'bird';
      for (let i = 1; i <= 240; i++) {
        F.tick(1);
        if (D.state === 'fighting') return { bird, ticks: i, hp: D.wizards.map((z) => z.hp), apart: apart() };
      }
      return { bird, ticks: null, hp: D.wizards.map((z) => z.hp), apart: apart() };
    },

    // One fight from a fresh start: who sits where, you 300 m over the ground at cruise, the rival
    // set down anew. It runs until it ends or `max` ticks are up, then `more` ticks on. What rows 9
    // and 10 ask is looked at after every tick, and so is what rows 2, 3 and 5 ask.
    fight(you, rival, max, more) {
      F.tick(1);
      D.drive(0, you);
      D.drive(1, control === 'idle' ? 'idle' : rival);
      const p = D.wizards[0];
      D.place(0, { pos: [p.pos[0], land.surfaceAt(p.pos[0], p.pos[2]) + 300, p.pos[2]], yaw: p.yaw, pitch: 0, speed: 43 });
      D.reset();
      const from = D.events.length;
      const seen = { lowest: 1e9, farthest: 0, step: 0, caught: 0, near: null, ended: null, state: null, back: null };
      let was = D.wizards[0].pos, i = 0;
      const tick = () => {
        F.tick(1);
        i++;
        const [a, b] = D.wizards;
        if (a.hp > 0) seen.lowest = Math.min(seen.lowest, above(a.pos));
        if (b.hp > 0 && b.shown) seen.lowest = Math.min(seen.lowest, above(b.pos));
        if (i > 240 && b.shown) seen.farthest = Math.max(seen.farthest, apart());
        seen.step = Math.max(seen.step, dist(a.pos, was));
        was = a.pos;
        if (traveller.caught) seen.caught++;
        if (seen.near === null && b.shown && apart() < 30) seen.near = i;
      };
      while (i < max && !over.includes(D.state)) tick();
      if (over.includes(D.state)) Object.assign(seen, { ended: i, state: D.state });
      const log = D.events.slice(from);
      for (let j = 1; j <= more; j++) {
        tick();
        if (seen.ended !== null && seen.back === null && !traveller.caught && D.state === 'fighting' && D.wizards.every((z) => z.hp === D.tune.hp)) seen.back = j;
      }
      return { ...seen, log, shown: D.wizards[1].shown };
    },

    // Rows 7 and 8: two wizards 300 m apart at one height, 300 m over the ground, flying straight
    // at each other at 185 m/s. The rival rams. You do what `you` says.
    headOn(you) {
      D.reset();
      F.tick(1);
      D.drive(0, you);
      D.drive(1, 'ram');
      const p = D.wizards[0], y = land.surfaceAt(p.pos[0], p.pos[2]) + 300;
      D.place(0, { pos: [p.pos[0], y, p.pos[2]], yaw: p.yaw, pitch: 0, speed: 185 });
      D.place(1, { pos: [p.pos[0] + Math.sin(p.yaw) * 300, y, p.pos[2] - Math.cos(p.yaw) * 300], yaw: p.yaw + Math.PI, pitch: 0, speed: 185 });
      const from = D.events.length, before = D.wizards.map((z) => z.hp);
      let nearest = 1e9, rolled = false;
      for (let i = 0; i < 240; i++) {
        F.tick(1);
        nearest = Math.min(nearest, apart());
        rolled ||= !!F.debug.flight.state.spinDir;
      }
      return { log: D.events.slice(from), lost: D.wizards.map((z, k) => before[k] - z.hp), nearest, rolled };
    },

    // Row 13: the rival 4 m from you and flying as you fly, with you `off` radians from its beak.
    aside(off, you = 'idle') {
      D.reset();
      F.tick(1);
      D.drive(0, you);
      D.drive(1, 'ram');
      const p = D.wizards[0], y = land.surfaceAt(p.pos[0], p.pos[2]) + 300, a = p.yaw + Math.PI + off;
      D.place(0, { pos: [p.pos[0], y, p.pos[2]], yaw: p.yaw, pitch: 0, speed: 43 });
      D.place(1, { pos: [p.pos[0] + Math.sin(a) * 4, y, p.pos[2] - Math.cos(a) * 4], yaw: p.yaw, pitch: 0, speed: 43 });
      const from = D.events.length;
      for (let i = 0; i < 120; i++) F.tick(1);
      const log = D.events.slice(from);
      const blows = (type) => log.filter((e) => e.type === type && e.on === 0).map((e) => e.damage);
      return { swings: log.filter((e) => e.type === 'swing' && e.by === 1).length, hits: blows('hit'), glanced: blows('glanced'), apart: apart() };
    },

    // Row 14: the mark on the screen, with the rival 120 m ahead, 120 m behind, and then stooping.
    // The view's lean toward the rival is switched off for this row and the next (it is absent in a
    // build without one). Both set the rival down and look at once, and a view still leaning toward
    // where the rival was puts "dead ahead" off the middle. The lean has a judge of its own,
    // tools/fight-camera.mjs; these two rows judge the mark and the body.
    mark() {
      const el = document.getElementById('rival'), has = (c) => el.classList.contains(c);
      F.debug.camera.framing = false;
      D.reset();
      F.tick(1);
      D.drive(0, 'idle');
      D.drive(1, 'idle');
      F.step(240);
      const put = (far) => {
        const p = D.wizards[0];
        D.place(1, { pos: [p.pos[0] + Math.sin(p.yaw) * far, p.pos[1], p.pos[2] - Math.cos(p.yaw) * far], yaw: p.yaw, pitch: 0, speed: 43 });
        F.step(2);
        const r = el.getBoundingClientRect();
        return { show: has('show'), off: has('off'), x: r.left / innerWidth, y: r.top / innerHeight };
      };
      const ahead = put(120), behind = put(-120);
      D.drive(1, 'bot');
      let waited = null;
      for (let i = 1; i <= 3600 && waited === null; i++) {
        F.tick(1);
        if (D.wizards[1].phase === 'stoop') waited = i;
      }
      F.step(1);
      F.debug.camera.framing = true;
      return { ahead, behind, waited, stoop: has('stoop') && D.wizards[1].phase === 'stoop' };
    },

    // Row 15: the rival's body in the picture. The world held still and drawn three times: with the
    // rival 25 m ahead of you, with the duel off (which leaves it out), and with it off again. What
    // counts is how many pixels changed by more than a tenth of full brightness.
    body() {
      F.debug.camera.framing = false;
      D.reset();
      F.tick(1);
      D.drive(0, 'idle');
      D.drive(1, 'idle');
      F.step(240);
      const p = D.wizards[0];
      D.place(1, { pos: [p.pos[0] + Math.sin(p.yaw) * 25, p.pos[1] + 3, p.pos[2] - Math.cos(p.yaw) * 25], yaw: p.yaw, pitch: 0, speed: 43 });
      const world = document.getElementById('world'), copy = document.createElement('canvas');
      copy.width = world.width;
      copy.height = world.height;
      const ctx = copy.getContext('2d', { willReadFrequently: true });
      const grab = (on) => {
        D.on = on;
        F.capture(16);
        ctx.drawImage(world, 0, 0);
        return ctx.getImageData(0, 0, copy.width, copy.height).data;
      };
      const changed = (a, b) => {
        let n = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 77) n++;
        }
        return n;
      };
      const shown = grab(true), hidden = grab(false), again = grab(false);
      D.on = true;
      F.debug.camera.framing = true;
      return { there: D.wizards[1].shown, body: changed(shown, hidden), still: changed(hidden, again), size: [copy.width, copy.height] };
    },

    // Row 11: you on foot in the valley, and the rival left to itself for 2400 ticks.
    afoot() {
      D.reset();
      F.tick(1);
      const before = D.wizards.map((z) => z.hp), from = D.events.length;
      F.walk({ x: 3500, z: 1500, heading: 0.4 });
      let lowest = 1e9, there = 0, walking = 0;
      for (let i = 0; i < 2400; i++) {
        F.tick(1);
        const b = D.wizards[1];
        if (b.shown) { there++; lowest = Math.min(lowest, above(b.pos)); }
        if (traveller.form === 'human' && !traveller.caught) walking++;
      }
      const log = D.events.slice(from);
      return {
        lowest, there, walking, before, hp: D.wizards.map((z) => z.hp),
        swings: log.filter((e) => e.type === 'swing').length, hits: log.filter((e) => e.type === 'hit' || e.type === 'glanced').length,
      };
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
const num = (v, places = 1) => (v === null || v === undefined ? 'never' : Number(v).toFixed(places));
const hitsOn = (log, on) => log.filter((e) => e.type === 'hit' && e.on === on && e.damage > 0);
const median = (v) => { const s = [...v].sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };

const rootAt = process.argv.indexOf('--root');
const server = await startServer({ quiet: true, root: rootAt > 0 ? process.argv[rootAt + 1] : undefined });
if (control) console.log(`control ${control}: rows ${BREAKS[control].join(', ')} must fail`);
try {
  await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor, logs }) => {
    // Every fight starts from a page of its own.
    const boot = async (duel = true) => {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Page.navigate', { url: `${server.url}${GAME}${duel ? '&duel=1' : ''}` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
      note(await evaluate(`(${pin.toString()})(${JSON.stringify(START)})`));
      await evaluate('__fernweh.setTime(15), true');
      if (duel) await evaluate(`(${kit.toString()})(${JSON.stringify(control)})`);
    };
    const J = (call) => evaluate(`J.${call}`);
    // What rows 9 and 10 ask of every fight in rows 3, 5 and 6.
    const fights = [];
    let fetched = 0;

    await boot();
    const tune = await J('tune()');
    if (wanted(1)) {
      const s = await J('start()');
      fetched = await J('fetched()');
      row(1, s.bird && s.ticks !== null && s.hp.every((h) => h === 100) && s.apart >= 350 && s.apart <= 450,
        `start: fighting ${s.ticks === null ? 'never' : `after ${s.ticks} tick${s.ticks > 1 ? 's' : ''}`} as a flying bird, health ${s.hp.join(' and ')}, the rival ${num(s.apart)} m away (bar 350 to 450)`);
    }

    // Rows 2, 3 and 4 are one fight: you idle, 300 m up, and the rival's bot.
    if (wanted(2, 3, 4)) {
      const f = await J(`fight('idle', 'bot', 21600, 3600)`);
      fights.push(f);
      row(2, f.near !== null && f.near <= 3600, `closes: the rival within 30 m at tick ${num(f.near, 0)} (bar 3600)`);
      const hits = hitsOn(f.log, 0);
      row(3, f.state === 'lost' && hits.length >= 3 && hits.every((e) => e.damage < 50) && f.back !== null,
        `the rival beats an idle player: ${f.state || 'no end'} at tick ${num(f.ended, 0)} (bar 21600), ${hits.length} hits took health (bar 3), the largest ${num(Math.max(0, ...hits.map((e) => e.damage)))} (under 50), awake and fighting again at 100 and 100 after ${num(f.back, 0)} more ticks (bar 3600)`);
      // Every blow that took health from you, and the rival's last tell before it.
      const blows = f.log.filter((e) => (e.type === 'hit' || e.type === 'glanced') && e.on === 0 && e.damage > 0);
      const warned = hits.map((h) => {
        const tell = f.log.filter((e) => e.type === 'tell' && e.by === 1 && e.tick < h.tick).pop();
        return tell && !blows.some((b) => b.tick > tell.tick && b.tick < h.tick) ? h.tick - tell.tick : null;
      });
      row(4, hits.length >= 3 && warned.every((t) => t !== null && t >= 84 && t <= 720),
        `warning: ${hits.length} hits on you (bar 3), ticks from the rival's tell to each: ${warned.map((t) => num(t, 0)).join(', ') || 'none'} (bar 84 to 720, no other hit between)`);
    }

    if (wanted(5)) {
      await boot();
      const f = await J(`fight('bot', 'idle', 21600, 600)`);
      fights.push(f);
      const hits = hitsOn(f.log, 1);
      row(5, f.state === 'won' && hits.length >= 3 && f.caught === 0 && f.step <= 5 && f.shown === false,
        `the bot in your seat beats an idle rival: ${f.state || 'no end'} at tick ${num(f.ended, 0)} (bar 21600) after ${hits.length} hits (bar 3), caught for ${f.caught} ticks, longest move in a tick ${num(f.step, 2)} m (bar 5), the rival ${f.shown ? 'still drawn' : 'not drawn'} 600 ticks on`);
    }

    if (wanted(6)) {
      const print = (f) => JSON.stringify(f.log.map((e) => [e.tick, e.type, e.by ?? null, e.on ?? null, e.damage === undefined ? null : e.damage.toFixed(3)]));
      await boot();
      const f = await J(`fight('bot', 'bot', 36000, 0)`);
      fights.push(f);
      let again = null;
      // A fight that never ended has nothing to repeat.
      if (f.ended !== null) {
        await boot();
        again = await J(`fight('bot', 'bot', 36000, 0)`);
        fights.push(again);
      }
      const yours = hitsOn(f.log, 1).length, its = hitsOn(f.log, 0).length;
      const same = again !== null && print(again) === print(f);
      row(6, f.ended !== null && yours + its >= 4 && yours >= 1 && its >= 1 && same,
        `bot against bot: ${f.state || 'no end'} at tick ${num(f.ended, 0)} (bar 36000), ${yours + its} hits (bar 4), ${yours} yours and ${its} the rival's (bar 1 each), a fresh page gives ${again === null ? 'nothing to compare' : same ? `the same ${f.log.length} events` : 'a different log'}`);
    }

    let lost7 = 0;
    if (wanted(7, 8)) {
      await boot();
      const r = await J(`headOn('ram')`);
      const a = hitsOn(r.log, 1)[0], b = hitsOn(r.log, 0)[0];
      lost7 = r.lost[0];
      row(7, !!a && !!b && a.tick === b.tick && a.closing >= 300 && b.closing >= 300 && a.damage === tune.max && b.damage === tune.max && r.lost.every((v) => v === tune.max),
        `head-on at top speed: hits at ticks ${a ? a.tick : 'none'} and ${b ? b.tick : 'none'}, closing ${a ? num(a.closing, 0) : '-'} and ${b ? num(b.closing, 0) : '-'} m/s (bar 300), health lost ${r.lost.map((v) => num(v)).join(' and ')} (TUNE.max is ${tune.max}), nearest ${num(r.nearest, 2)} m`);
    }
    if (wanted(8)) {
      const r = await J(`headOn('dodge')`);
      const swung = r.log.some((e) => e.type === 'swing' && e.by === 1);
      const how = r.log.find((e) => (e.type === 'hit' || e.type === 'glanced') && e.on === 0);
      row(8, lost7 > 0 && swung && r.rolled && r.lost[0] <= 0.25 * lost7,
        `a roll saves you: ${r.rolled ? 'rolled' : 'did not roll'}, the rival ${swung ? 'swung' : 'did not swing'}, ${how ? how.type : 'missed'}, you lost ${num(r.lost[0], 2)} of the ${num(lost7)} lost in row 7 (bar ${num(0.25 * lost7, 2)}), nearest ${num(r.nearest, 2)} m`);
    }

    if (wanted(9, 10)) {
      const lowest = Math.min(...fights.map((f) => f.lowest)), farthest = Math.max(...fights.map((f) => f.farthest));
      row(9, fights.length === 4 && lowest >= 0, `ground: over ${fights.length} fights (rows 3, 5 and 6 twice) the lowest living wizard was ${num(lowest)} m over the ground (bar 0)`);
      row(10, fights.length === 4 && farthest <= tune.leash, `leash: after the first 240 ticks the rival was never more than ${num(farthest, 0)} m from you (bar ${tune.leash})`);
    }

    if (wanted(11)) {
      const g = await J('afoot()');
      row(11, g.there === 2400 && g.walking === 2400 && g.swings === 0 && g.hits === 0 && g.hp.every((h, k) => h === g.before[k]) && g.lowest >= 60,
        `on the ground you are left alone: on foot for ${g.walking} of 2400 ticks with the rival in the sky for ${g.there}, ${g.swings} swings, ${g.hits} hits, health ${g.before.join(' and ')} then ${g.hp.join(' and ')}, the rival never under ${num(g.lowest)} m (bar 60)`);
    }

    if (wanted(12)) {
      await boot(false);
      const got = await evaluate(`({ duel: typeof __fernweh.hunt.duel, fetched: performance.getEntriesByType('resource').filter((r) => /duel[^/]*\\.js$/.test(r.name.split('?')[0])).length })`);
      row(12, got.duel === 'undefined' && got.fetched === 0 && fetched > 0,
        `no flag, no duel: with ?hunt=a alone hunt.duel is ${got.duel} and ${got.fetched} files named duel*.js were fetched (with duel=1, ${fetched})`);
    }
    // A blow needs the other in front of the beak: sixty degrees off it and no more.
    if (wanted(13)) {
      await boot();
      const ahead = await J('aside(0)'), within = await J(`aside(${Math.PI / 4})`), beside = await J(`aside(${Math.PI / 2})`);
      // And the glance, which the head-on roll never shows because it gets clean away: a roll begun as the blow lands.
      const rolled = await J(`aside(0, 'dodge')`);
      const lands = (r) => r.hits.length >= 1 && Math.abs(r.hits[0] - tune.min) < 1;
      const glance = rolled.glanced.length >= 1 && rolled.hits.length === 0 && Math.abs(rolled.glanced[0] - tune.min * tune.glance) < 0.5;
      row(13, lands(ahead) && lands(within) && beside.swings >= 1 && beside.hits.length === 0 && glance,
        `in front of the beak: a rival 4 m off, flying as you fly, lands ${ahead.hits.length} with you dead ahead and ${within.hits.length} with you 45 degrees off (bar 1 each, near TUNE.min), and ${beside.hits.length} of its ${beside.swings} swings with you 90 degrees off (bar 0 hits); a roll as it lands leaves ${rolled.glanced.length ? `a glance of ${num(rolled.glanced[0], 2)}` : 'no glance'} and ${rolled.hits.length} full hits (bar ${num(tune.min * tune.glance, 2)} and 0)`);
    }
    // Far off the rival is a few dots wide: the mark is how you find it and how you see it stoop.
    if (wanted(14)) {
      const m = await J('mark()');
      row(14, m.ahead.show && !m.ahead.off && Math.abs(m.ahead.x - 0.5) < 0.15 && m.behind.show && m.behind.off && m.stoop,
        `the mark: with the rival 120 m ahead it is ${m.ahead.show ? 'shown' : 'hidden'} ${m.ahead.off ? 'on the edge' : 'in view'} at ${num(m.ahead.x * 100, 0)}% across (bar 35 to 65), 120 m behind it is ${m.behind.off ? 'on the edge' : 'not on the edge'}, and ${m.waited === null ? 'the rival never stooped' : `after ${m.waited} ticks the rival stoops and the mark ${m.stoop ? 'beats' : 'does not beat'}`}`);
    }
    // Its body is your own bird's in another coat, and it has to be in the picture: no other row looks.
    if (wanted(15)) {
      const b = await J('body()');
      row(15, b.there && b.body >= 100 && b.still * 10 <= b.body,
        `the body: with the rival 25 m ahead ${b.body} pixels of a ${b.size.join('×')} frame are not what they are without it (bar 100), and ${b.still} change between two frames without it (bar a tenth of that)`);
    }
    const bad = logs.filter((l) => /^(exception|error)/.test(l));
    if (bad.length) console.log('page reported:\n  ' + [...new Set(bad)].slice(0, 6).join('\n  '));
  });

  // Row 16: what the duel costs the main thread a frame, on and off by turns in one session, the way
  // tools/hunt-cost.mjs takes it. Printed, not judged.
  if (!control && !process.argv.includes('--rules-only')) {
    await withPage({ width: 2429, height: 1366 }, async ({ send, evaluate, waitFor }) => {
      await send('Page.navigate', { url: `${server.url}${GAME}&duel=1` });
      await waitFor('window.__fernweh && window.__fernweh.ready', 'boot', 240000);
      await evaluate(`(${pin.toString()})(${JSON.stringify(START)})`);
      await evaluate('__fernweh.setTime(15), true');
      await evaluate(`(${kit.toString()})(null)`);
      await evaluate('__fernweh.tick(240), __fernweh.bench(30), true');
      await evaluate(`(() => {
        const gl = document.querySelector('canvas').getContext('webgl2'), px = new Uint8Array(4);
        window.cpu = (n) => {
          const t = [];
          for (let i = 0; i < n + 10; i++) {
            const t0 = performance.now();
            __fernweh.frame();
            const t1 = performance.now();
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            if (i >= 10) t.push(t1 - t0);
          }
          t.sort((a, b) => a - b);
          return t[t.length >> 1];
        };
        return true;
      })()`);
      const got = { on: [], off: [] };
      for (let r = 0; r < 6; r++) {
        for (const on of r % 2 ? [true, false] : [false, true]) {
          got[on ? 'on' : 'off'].push(await evaluate(`(__fernweh.hunt.duel.on = ${on}, __fernweh.step(30), window.cpu(90))`));
        }
      }
      const state = await evaluate('__fernweh.hunt.duel.state');
      const off = median(got.off), on = median(got.on);
      console.log(`cost: ${on - off < -0.005 ? '-' : '+'}${Math.abs(on - off).toFixed(2)} ms median (a frame at 2429×1366, the duel off ${off.toFixed(2)} ms, on ${on.toFixed(2)} ms, still ${state})`);
    });
  }
} finally {
  await server.close();
}

if (control) {
  const stood = BREAKS[control].filter((n) => rows.get(n) !== false);
  console.log(stood.length ? `control ${control}: FAIL, row ${stood.join(', ')} did not fail` : `control ${control}: ok, all ${BREAKS[control].length} rows failed as they must`);
  process.exitCode = stood.length ? 1 : 0;
} else {
  const good = [...rows.values()].filter(Boolean).length;
  console.log(`${good}/15 rows ok`);
  process.exitCode = good === 15 && rows.size === 15 ? 0 : 1;
}
