// Judges the pacing of the picture's size (src/core/pace.js, docs/mobile.md) against machines made
// of numbers, so it runs the same on a busy day: a frame costs so many ms and so many more for each
// million pixels, and is shown on a screen of so many refreshes a second. These are not phones.
// They are the ways a phone can be slow, each tried against the desk's pacing (main's `decide`, as
// src/main.js applies it) and as it is in the hand: slow for its pixels, very slow for its pixels,
// held to thirty by the screen with room to spare, and slow for something that is not pixels. The
// desk's pacing is checked against the rule as it was before (kept here, word for word, as the
// control): with no meadow to cut, every choice must be the one made then.
//   node tools/pace.mjs
import { decide, fresh, createHand } from '../src/core/pace.js';

// The pacing as it was in src/main.js before this: eighty frames, the middle one, a seventh off each time.
function createOld() {
  const times = [];
  const s = { steady: 0, ceiling: 1, since: 0, climbed: false, resizes: 0 };
  return {
    state: s,
    frame(dt, quality) {
      times.push(dt);
      if (times.length < 80) return null;
      const typical = times.splice(0).sort((a, b) => a - b)[40];
      let next = quality;
      if (++s.since > 45) s.ceiling = 1;
      if (typical > 0.0215) {
        if (s.climbed) s.ceiling = quality * 0.96;
        next = Math.max(0.5, quality * 0.85);
        s.steady = 0;
      } else if (typical < 0.0172 && ++s.steady >= 5) {
        next = Math.min(s.ceiling, quality * 1.16);
        s.steady = 0;
      } else if (typical >= 0.0172) s.steady = 0;
      if (Math.abs(next - quality) <= 0.04) return null;
      s.climbed = next > quality;
      if (!s.climbed) s.since = 0;
      s.resizes++;
      return next;
    },
  };
}

// The desk, as src/main.js paces it: eighty frames, then `decide`. These machines draw no grass,
// so the grass is never asked to give way and only the picture's size is decided.
function createDesk() {
  const times = [];
  let s = fresh();
  const state = { resizes: 0 };
  return {
    state,
    frame(dt, quality) {
      times.push(dt);
      if (times.length < 80) return null;
      const sorted = times.splice(0).sort((a, b) => a - b);
      s = decide({ ...s, quality }, { typical: sorted[40], late: sorted[Math.floor(sorted.length * 0.95)], grass: 0 });
      if (s.quality === quality) return null;
      state.resizes++;
      return s.quality;
    },
  };
}

// A machine: `fixed` ms a frame whatever its size, `each` ms more for each million pixels, a screen of
// `hz`, and `full` million pixels at quality 1. `main: true` is one whose slowness is in the script,
// which waits whole refreshes; otherwise frames take turns at one refresh and two, as a busy GPU's do.
function play(machine, pace, { start = 1, seconds = 90 } = {}) {
  const { fixed, each, hz = 60, full, main = false, rebuild = 0.12 } = machine;
  const T = 1 / hz;
  let quality = start, t = 0, owed = 0, changed = 0, under30 = 0, seed = 12345;
  const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5) * 0.08;
  const tail = [];
  while (t < seconds) {
    const cost = ((fixed + each * full * quality * quality) / 1000) * (1 + noise());
    let gap;
    if (main) gap = Math.max(1, Math.ceil(cost / T - 1e-9)) * T;
    else {
      owed += Math.max(cost, T);
      gap = Math.max(1, Math.floor(owed / T + 1e-9)) * T;
      owed -= gap;
    }
    t += gap;
    if (gap > 1 / 30 + 1e-6) under30 += gap;
    if (t > seconds - 10) tail.push(gap);
    const next = pace.frame(Math.min(gap, 0.25), quality);
    if (next !== null) {
      quality = next;
      changed = t;
      t += rebuild;                      // every surface is made again: a hitch
    }
  }
  const fps = tail.length / tail.reduce((a, b) => a + b, 0);
  return { quality, mp: full * quality * quality, fps, settled: changed, rebuilds: pace.state.resizes, under30 };
}

let failed = 0;
const say = (claim, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? '  ok ' : 'FAIL '} ${claim}${detail ? `  —  ${detail}` : ''}`);
};
const told = (r) => `${r.fps.toFixed(0)} a second at ${r.mp.toFixed(2)} MP (${Math.round(r.quality * 100)}%), settled after ${r.settled.toFixed(0)} s and ${r.rebuilds} rebuilds, ${r.under30.toFixed(0)} s spent under thirty`;

// A phone of three device pixels to one: 3.0 MP in full, begun at two to one, let down as far as one to one.
const PHONE = { full: 3.01, start: 2 / 3, floor: 0.34 };
const was = (m, o) => play({ full: PHONE.full, ...m }, createDesk(), o);
const now = (m, o) => play({ full: PHONE.full, ...m }, createHand({ floor: PHONE.floor }), { start: PHONE.start, ...o });
const tell = (name, a, b) => console.log(`${name}\n      was: ${told(a)}\n      now: ${told(b)}`);

{
  const m = { fixed: 5, each: 9.5 }, a = was(m), b = now(m);
  tell('slow for its pixels (5 ms and 9.5 for each million)', a, b);
  say('a phone slow for its pixels is brought near sixty, where it was left at forty', b.fps > 56 && a.fps < 48 && b.settled < 30 && b.rebuilds <= 6, `${b.fps.toFixed(0)} a second, was ${a.fps.toFixed(0)}`);
}
{
  const m = { fixed: 8, each: 30 }, a = was(m), b = now(m);
  tell('very slow for its pixels (8 ms and 30 for each million)', a, b);
  say('a very slow one gets as much as there is to give, and sooner', b.fps > a.fps * 1.3 && b.settled < a.settled / 2 && b.under30 < a.under30 / 3, `${b.fps.toFixed(0)} a second after ${b.under30.toFixed(1)} s under thirty, where it had ${a.fps.toFixed(0)} after ${a.under30.toFixed(0)} s`);
}
{
  const m = { fixed: 3, each: 3, hz: 30 }, a = was(m), b = now(m);
  tell('held to thirty by its screen, with room to spare (3 ms and 3 for each million)', a, b);
  say('a screen held to thirty costs no pixels', b.fps > 29 && b.quality >= PHONE.start - 0.01 && a.quality <= 0.53, `kept at ${Math.round(b.quality * 100)}% where it fell to ${Math.round(a.quality * 100)}%`);
}
{
  const m = { fixed: 29, each: 1, main: true }, a = was(m), b = now(m);
  tell('slow for something that is not pixels (29 ms and 1 for each million)', a, b);
  say('slowness that is not pixels costs no pixels', b.quality >= PHONE.start - 0.01 && Math.abs(b.fps - a.fps) < 1.5 && a.quality <= 0.53, `kept at ${Math.round(b.quality * 100)}% where it fell to ${Math.round(a.quality * 100)}% for the same ${a.fps.toFixed(0)} a second`);
}
{
  // Slow for its pixels on a screen that shows a late frame for two whole refreshes, so that a step
  // down shows nothing until it is enough: the way down must not be given up half way.
  const m = { fixed: 6, each: 20, main: true }, a = was(m), b = now(m);
  tell('slow for its pixels, on a screen that hides a step half taken (6 ms and 20 for each million)', a, b);
  say('a step that shows nothing yet is not mistaken for one that does nothing', b.fps > 57, `${b.fps.toFixed(0)} a second at ${Math.round(b.quality * 100)}%`);
}
{
  // The saving mode comes on a minute in and goes off a minute later; the picture should be none the worse after.
  const pace = createHand({ floor: PHONE.floor });
  const m = { full: PHONE.full, fixed: 3, each: 3 };
  const first = play(m, pace, { start: PHONE.start, seconds: 60 });
  const saving = play({ ...m, hz: 30 }, pace, { start: first.quality, seconds: 60 });
  const after = play(m, pace, { start: saving.quality, seconds: 60 });
  say('thirty for a minute and back leaves the picture as it was', saving.quality >= first.quality - 0.01 && after.quality >= first.quality - 0.01 && after.fps > 57, `${Math.round(first.quality * 100)}% → ${Math.round(saving.quality * 100)}% while saving → ${Math.round(after.quality * 100)}% and ${after.fps.toFixed(0)} a second after`);
}
{
  // An hour of it: how often the picture is rebuilt once it has found its size.
  const m = { fixed: 5, each: 9.5 }, b = now(m, { seconds: 3600 });
  say('left alone for an hour it does not keep rebuilding', b.rebuilds <= 12 && b.fps > 56, `${b.rebuilds} rebuilds in the hour, ${b.fps.toFixed(0)} a second at the end`);
  const c = now({ fixed: 3, each: 3, hz: 30 }, { seconds: 3600 });
  say('nor for an hour held to thirty', c.rebuilds <= 24 && c.quality >= PHONE.start - 0.01, `${c.rebuilds} rebuilds in the hour, at ${Math.round(c.quality * 100)}% at the end`);
}

// Desks: full is the 3.3 MP the budget allows. Whatever the desk, every choice must be the one made before.
const same = (a, b) => a.rebuilds === b.rebuilds && Math.abs(a.quality - b.quality) < 1e-12 && Math.abs(a.settled - b.settled) < 1e-9 && Math.abs(a.under30 - b.under30) < 1e-9;
{
  const desks = [{ fixed: 2, each: 3.2 }, { fixed: 3, each: 4.9 }, { fixed: 4, each: 6.5 }, { fixed: 4, each: 9 }, { fixed: 8, each: 30 }, { fixed: 3, each: 3, hz: 30 }, { fixed: 29, each: 1, main: true }, { fixed: 2, each: 2, hz: 120 }];
  const runs = desks.map((m) => [play({ full: 3.32, ...m }, createOld(), { seconds: 240 }), play({ full: 3.32, ...m }, createDesk(), { seconds: 240 })]);
  const differ = runs.filter(([a, b]) => !same(a, b)).length;
  say('control: with no meadow to cut, every desk is paced exactly as before', differ === 0, `${desks.length} desks over four minutes each, ${differ} differ; they end at ${runs.map(([, b]) => `${Math.round(b.quality * 100)}%`).join(' ')}`);
  const stray = desks.map((m) => [play({ full: 3.32, ...m }, createDesk(), { seconds: 240 }), play({ full: 3.32, ...m }, createHand(), { seconds: 240 })]).filter(([a, b]) => !same(a, b)).length;
  say('control: the pacing in the hand is another pacing', stray > 0, `${stray} of ${desks.length} differ from before`);
}
process.exitCode = failed ? 1 : 0;
