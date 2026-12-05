// The pace of the picture, judged as arithmetic: src/core/pace.js decides, once for each window of
// 80 frames, whether to cut grass, drop resolution, or give either back. No page and no clock: the
// windows are made up here and fed in, so nothing is timed and the machine's speed changes nothing.
//   node tools/pace-check.mjs [--root checkout]
// The fault this was written for: after one drop the resolution climbs back to 0.85 × 1.16 = 0.986
// and stops, because the last 0.014 is smaller than the smallest change made (0.04). The grass waited
// for 0.99, so once cut it stayed cut for the rest of the session. A second way it stayed cut: only a
// meadow over 2000 blades could grow back, and the cut itself can take the count drawn under that line.
// Row 1 is the control: the rule as it stood before the fix, kept below, must still strand the grass
// on the windows the rule now is judged on. If it does not, rows 2 to 5 prove nothing.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const at = process.argv.indexOf('--root');
const root = at > 0 ? resolve(process.argv[at + 1]) : join(dirname(fileURLToPath(import.meta.url)), '..');

// The rule as adapt() in src/main.js had it before the fix, line for line: only where its numbers
// are kept has changed (they were `pace`, `quality` and `plants.grassTarget` there).
function before(state, { typical, late, grass }) {
  const pace = { ...state };
  let { quality, grassTarget } = state;
  const done = () => ({ ...pace, quality, grassTarget });
  if (grass > 2000) {
    if (late > 0.022) {
      pace.meadowSteady = 0;
      if (grassTarget > 0.65) {
        grassTarget = Math.max(0.65, grassTarget - 0.18);
        return done();
      }
    } else if (late < 0.0185 && typical < 0.0172 && quality >= 0.99) {
      if (++pace.meadowSteady >= 6) {
        grassTarget = Math.min(1, grassTarget + 0.12);
        pace.meadowSteady = 0;
      }
    } else pace.meadowSteady = 0;
  }
  let next = quality;
  if (++pace.since > 45) pace.ceiling = 1;
  if (typical > 0.0215) {
    if (pace.climbed) pace.ceiling = quality * 0.96;
    next = Math.max(0.5, quality * 0.85);
    pace.steady = 0;
  } else if (typical < 0.0172 && ++pace.steady >= 5) {
    next = Math.min(pace.ceiling, quality * 1.16);
    pace.steady = 0;
  } else if (typical >= 0.0172) pace.steady = 0;
  if (Math.abs(next - quality) > 0.04) {
    pace.climbed = next > quality;
    if (!pace.climbed) pace.since = 0;
    quality = next;
  }
  return done();
}

// Two kinds of window in a busy meadow (5000 blades; the grass gives way first above 2000): one a
// 26 ms frame with its slowest at 30, one a 14 ms frame with its slowest at 16.
const SLOW = { typical: 0.026, late: 0.030, grass: 5000 };
const QUICK = { typical: 0.014, late: 0.016, grass: 5000 };
const START = { quality: 1, grassTarget: 1, steady: 0, meadowSteady: 0, ceiling: 1, since: 0, climbed: false };

// A run of windows through a rule: every state on the way, and how often anything was changed.
function run(rule, windows, from = START) {
  const states = [from];
  for (const w of windows) states.push(rule(states[states.length - 1], w));
  const changed = (k) => states.filter((s, i) => i > 0 && s[k] !== states[i - 1][k]).length;
  return { states, end: states[states.length - 1], resizes: changed('quality'), grassChanges: changed('grassTarget') };
}
const many = (w, n) => Array.from({ length: n }, () => w);
const first = (states, test) => { const i = states.findIndex(test); return i < 0 ? null : i; };
const pic = (q) => q.toFixed(3);

const rows = [];
const row = (n, ok, text) => {
  rows.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${n}  ${text}`);
};

// Three slow windows cut the grass twice and then drop the resolution once. Then sixty quick ones.
const spell = [...many(SLOW, 3), ...many(QUICK, 60)];
const old = run(before, spell);
const cut = old.states[3];
row(1, cut.grassTarget === 0.65 && cut.quality === 0.85 && old.end.grassTarget === 0.65 && old.end.quality < 0.99,
  `control, the rule before the fix: three slow windows leave grass ${cut.grassTarget} and picture ${pic(cut.quality)}; sixty quick windows later the picture is at ${pic(old.end.quality)} and the grass still ${old.end.grassTarget} (must stay cut, under 1, for this control to hold)`);

const file = join(root, 'src/core/pace.js');
if (!existsSync(file)) {
  for (const n of [2, 3, 4, 5, 6]) row(n, false, `no src/core/pace.js in ${root}: the rule is still inside adapt() in src/main.js, where it cannot be judged without a page`);
} else {
  const { decide, atTop, fresh } = await import(pathToFileURL(file).href);
  const begins = JSON.stringify(fresh()) === JSON.stringify(START);

  // Row 2. The same windows through the rule as it is. The resolution has its turn first (five quick
  // windows), then the grass grows back in three steps of six windows each: 5 + 18 = 23.
  const now = run(decide, spell);
  const sharp = first(now.states.slice(3), (s) => atTop(s) && s.quality > 0.85), grown = first(now.states.slice(3), (s) => s.grassTarget === 1);
  row(2, begins && now.states[3].grassTarget === 0.65 && now.states[3].quality === 0.85 && sharp !== null && sharp <= 5 && grown !== null && grown <= 23 && now.end.grassTarget === 1 && now.end.quality === 0.85 * 1.16,
    `the rule now, on the same windows: the picture is back at ${pic(now.end.quality)} after ${sharp ?? 'no'} quick windows (bar 5), as high as it goes, since the last ${(1 - now.end.quality).toFixed(3)} to full is under the smallest change, 0.04; the grass is back to ${now.end.grassTarget} after ${grown ?? 'no'} (bar 23), with ${now.resizes} changes of resolution in all (bar 2)`);

  // How many drops it takes to strand the grass. Not judged: printed so the control's reach is plain.
  for (const drops of [1, 2, 3, 4]) {
    const windows = [...many(SLOW, 2 + drops), ...many(QUICK, 80)];
    const a = run(before, windows).end, b = run(decide, windows).end;
    console.log(`      after ${drops} drop${drops > 1 ? 's' : ''} of resolution and 80 quick windows: before the fix picture ${pic(a.quality)}, grass ${a.grassTarget}; now picture ${pic(b.quality)}, grass ${b.grassTarget}`);
  }

  // Row 3. Quick windows alone ask for nothing.
  const calm = run(decide, many(QUICK, 200));
  row(3, calm.resizes === 0 && calm.grassChanges === 0 && calm.end.quality === 1 && calm.end.grassTarget === 1,
    `200 quick windows from the start: ${calm.resizes} changes of resolution and ${calm.grassChanges} of grass (bar 0 and 0), ending at picture ${pic(calm.end.quality)} and grass ${calm.end.grassTarget}`);

  // Row 4. Slow windows alone go down and stay down. The resolution stops at 0.85 × 0.85 × 0.85 × 0.85
  // = 0.522, not at the floor of 0.5: the last 0.022 is under the smallest change. It did so before
  // the fix too, and the fix leaves it alone.
  const hard = run(decide, many(SLOW, 200)), was = run(before, many(SLOW, 200));
  const settled = first(hard.states, (s) => s.quality === hard.end.quality && s.grassTarget === hard.end.grassTarget);
  const rose = hard.states.some((s, i) => i > 0 && (s.quality > hard.states[i - 1].quality || s.grassTarget > hard.states[i - 1].grassTarget));
  row(4, hard.end.grassTarget === 0.65 && hard.end.quality <= 0.5 + 0.04 && hard.end.quality >= 0.5 && !rose && settled <= 10 && hard.end.quality === was.end.quality,
    `200 slow windows from the start: down to picture ${pic(hard.end.quality)} and grass ${hard.end.grassTarget} by window ${settled} and unchanged for the other ${200 - settled}, never once rising (bar: grass 0.65, picture within one smallest change, 0.04, of the 0.5 floor; before the fix it also stopped at ${pic(was.end.quality)})`);

  // Row 5. Everything but the grass's way back is as it was. Seeded windows of every kind are put
  // through the rule now; at each step the rule before the fix is given the same state and window.
  // The two may differ only where the fixes say, and then only in the grass and its count of easy
  // windows: in a meadow, on easy windows with the resolution at its top but under 0.99; and under the
  // meadow's line while the grass is still cut, where before nothing counted towards its way back.
  let seed = 12345;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let same = 0, gate = 0, under = 0, other = 0, sample = null;
  for (let trip = 0; trip < 400; trip++) {
    let s = START;
    // Each trip leans slow or quick by its own amount, so long quick spells and long slow ones both happen.
    const lean = rand();
    for (let i = 0; i < 300; i++) {
      const typical = rand() < lean ? 0.012 + rand() * 0.005 : 0.016 + rand() * 0.014;
      const w = { typical, late: typical * (1 + rand() * 0.6), grass: rand() < 0.8 ? 5000 : 500 };
      const a = before(s, w), b = decide(s, w);
      const { meadowSteady: m1, grassTarget: g1, ...restA } = a, { meadowSteady: m2, grassTarget: g2, ...restB } = b;
      const grassOnly = JSON.stringify(restA) === JSON.stringify(restB);
      if (JSON.stringify(a) === JSON.stringify(b)) same++;
      else if (grassOnly && w.grass > 2000 && w.late < 0.0185 && w.typical < 0.0172 && s.quality < 0.99 && atTop(s)) {
        gate++;
        sample ??= s.quality;
      } else if (grassOnly && w.grass <= 2000 && s.grassTarget < 1) under++;
      else other++;
      s = b;
    }
  }
  row(5, other === 0 && gate >= 100 && under >= 100 && same >= 10000,
    `the same as before but for the grass's way back: over ${same + gate + under + other} seeded windows the rule now and the rule before the fixes, given the same state, agree on ${same}; ${gate} differ in the grass alone in a meadow with the resolution at its top and under 0.99 (the first at ${sample === null ? 'none' : pic(sample)}), and ${under} in the grass alone under the meadow's line with the grass cut (bar 100 of each); ${other} differ any other way (bar 0)`);

  // Row 6. One slow window just over the meadow's line cuts the grass, and the cut takes the count
  // under the line (2050 blades, then 1800). Quick windows from there must bring all of it back:
  // the resolution never dropped, so the grass's turn comes at once, two steps of six windows.
  const edge = [{ typical: 0.026, late: 0.030, grass: 2050 }, ...many({ typical: 0.014, late: 0.016, grass: 1800 }, 300)];
  const stuck = run(before, edge), back = run(decide, edge);
  const whole = first(back.states.slice(1), (s) => s.grassTarget === 1);
  const cutTo = 1 - 0.18;
  row(6, stuck.states[1].grassTarget === cutTo && stuck.end.grassTarget === cutTo && back.states[1].grassTarget === cutTo && whole !== null && whole <= 12 && back.end.grassTarget === 1 && back.resizes === 0,
    `cut at the meadow's edge: one slow window at 2050 blades cuts the grass to ${back.states[1].grassTarget.toFixed(2)}; at 1800 blades it is all back after ${whole ?? 'no'} quick windows (bar 12) with ${back.resizes} changes of resolution (bar 0). Before the fix it was still ${stuck.end.grassTarget.toFixed(2)} after 300 (must stay cut for this row to mean anything)`);
}

const good = rows.filter(Boolean).length;
console.log(`${good}/6 rows ok`);
process.exitCode = good === 6 && rows.length === 6 ? 0 : 1;
