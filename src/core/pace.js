// The pace of the picture: what to give up when frames run slow, and when to take it back.
// One decision for each window of frames, as plain arithmetic: no canvas, no clock, no page.
// main.js measures the window and applies what comes back; tools/pace-check.mjs judges the rule.

const SLOW = 0.0215;        // a typical frame longer than this (seconds) costs resolution
const QUICK = 0.0172;       // a typical frame shorter than this is quick enough to earn it back
const PATIENCE = 5;         // quick windows in a row before the resolution climbs
const DROP = 0.85, CLIMB = 1.16, FLOOR = 0.5;
// Each change of resolution rebuilds the picture, so one smaller than this is never made.
const SMALLEST = 0.04;
const FORGET = 45;          // windows after a drop until the resolution may try for full again
const MEADOW = 2000;        // blades drawn before the grass is asked to give way first
const LATE = 0.022;         // the slowest frames (the 95th in a hundred) longer than this cut grass
const EASY = 0.0185;        // and shorter than this, with a quick typical frame, let it grow back
const CUT = 0.18, GROW = 0.12, SPARSE = 0.65;
const SEASON = 6;           // easy windows in a row for each step the grass grows back

// Where a climb from here would take the resolution.
const climbFrom = (s) => Math.min(s.ceiling, s.quality * CLIMB);

// The resolution is as high as it can go for now: the next climb is too small to be made.
// After one drop it comes back to 0.85 × 1.16 = 0.986 and stops there, 0.014 short of full, so
// asking for full resolution before the grass may return would keep it cut for good.
export const atTop = (s) => climbFrom(s) - s.quality <= SMALLEST;

// A session's first state: full resolution, all the grass, nothing remembered.
export const fresh = () => ({ quality: 1, grassTarget: 1, steady: 0, meadowSteady: 0, ceiling: 1, since: 0, climbed: false });

// One window of frames.
//   state    quality (the picture's scale) and grassTarget (the share of grass kept), both of
//            which the caller applies, and what the rule remembers between windows
//   typical  the median frame of the window, in seconds; late, its 95th in a hundred
//   grass    blades drawn
// Returns the next state. A new quality means the picture is to be rebuilt at that scale.
export function decide(state, { typical, late, grass }) {
  const s = { ...state };
  // A busy meadow gives up distant grass before the whole sky and horse lose resolution.
  // Near blades keep their silhouette; the middle ring fades into the same coloured turf.
  // Only a busy meadow is cut, but cut grass may grow back anywhere: the cut itself can take the
  // blades drawn under the meadow's line, and waiting for the line again would keep them cut.
  const meadow = grass > MEADOW, growing = meadow || s.grassTarget < 1;
  if (meadow && late > LATE) {
    s.meadowSteady = 0;
    if (s.grassTarget > SPARSE) {
      s.grassTarget = Math.max(SPARSE, s.grassTarget - CUT);
      return s;
    }
  } else if (growing && late < EASY && typical < QUICK && atTop(s)) {
    // Grass went first, so it comes back last: only once the resolution has had its turn.
    if (++s.meadowSteady >= SEASON) {
      s.grassTarget = Math.min(1, s.grassTarget + GROW);
      s.meadowSteady = 0;
    }
  } else if (growing) s.meadowSteady = 0;
  // Drop quickly and climb back only after a steady spell.
  let next = s.quality;
  if (++s.since > FORGET) s.ceiling = 1;
  if (typical > SLOW) {
    // A climb that had to be given back: do not climb so far again for a while.
    if (s.climbed) s.ceiling = s.quality * 0.96;
    next = Math.max(FLOOR, s.quality * DROP);
    s.steady = 0;
  } else if (typical < QUICK && ++s.steady >= PATIENCE) {
    next = climbFrom(s);
    s.steady = 0;
  } else if (typical >= QUICK) s.steady = 0;
  if (Math.abs(next - s.quality) > SMALLEST) {
    s.climbed = next > s.quality;
    if (!s.climbed) s.since = 0;
    s.quality = next;
  }
  return s;
}
