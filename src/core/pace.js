// @ts-check
// The pace of the picture: what to give up when frames run slow, and when to take it back.
// One decision for each window of frames, as plain arithmetic: no canvas, no clock, no page.
// main.js measures the window and applies what comes back; tools/pace-check.mjs judges the rule.
import { clamp } from './math.js';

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
/** @typedef {import('../types/core.d.ts').PaceState} PaceState */
/** @typedef {import('../types/core.d.ts').PaceSample} PaceSample */
/** @typedef {import('../types/core.d.ts').HandState} HandState */
/** @typedef {import('../types/core.d.ts').HandPace} HandPace */

/** @param {PaceState} s */
const climbFrom = (s) => Math.min(s.ceiling, s.quality * CLIMB);

// The resolution is as high as it can go for now: the next climb is too small to be made.
// After one drop it comes back to 0.85 × 1.16 = 0.986 and stops there, 0.014 short of full, so
// asking for full resolution before the grass may return would keep it cut for good.
/** @param {PaceState} s */
export const atTop = (s) => climbFrom(s) - s.quality <= SMALLEST;

// A session's first state: full resolution, all the grass, nothing remembered.
/** @returns {PaceState} */
export const fresh = () => ({ quality: 1, grassTarget: 1, steady: 0, meadowSteady: 0, ceiling: 1, since: 0, climbed: false });

// One window of frames.
//   state    quality (the picture's scale) and grassTarget (the share of grass kept), both of
//            which the caller applies, and what the rule remembers between windows
//   typical  the median frame of the window, in seconds; late, its 95th in a hundred
//   grass    blades drawn
// Returns the next state. A new quality means the picture is to be rebuilt at that scale.
/**
 * @param {PaceState} state
 * @param {PaceSample} sample
 * @returns {PaceState}
 */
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

// In the hand (docs/mobile.md, judged by tools/pace.mjs) the picture is paced more closely, because
// a phone has more pixels than it can draw and a screen that shows every late frame twice:
//   by the mean, since frames that take turns at one refresh and two have a middle that says "fine";
//   in as few steps down as the slowness asks, judged every second and a half when frames are slow;
//   and a way down that bought nothing is taken back whole. Where the screen itself sets the pace
//   (a phone saving its battery shows thirty a second however little is drawn), or the wait is not
//   for pixels at all, a smaller picture is only a worse one.
// The grass is left alone in the hand: the cut above waits for full resolution before it gives the
// grass back, and a phone seldom draws at full resolution, so the grass would stay cut for good.
const SCREEN = 1 / 60;       // the pace asked of every machine, in seconds a frame
const WINDOW = 80;           // frames judged together
const LONG = 1.4;            // or this many seconds of them, where frames are slow
const LAGGING = 1.06, KEEPING = 1.015;   // one frame in sixteen late is slow, one in sixty is not
const HELPED = 0.92;         // a way down that leaves frames taking more than this of what they took did nothing
const WAIT = 20;             // windows before an accepted pace is tried again; doubled each time it holds
const SPELL = 45;            // windows after a step down before the way up is open again

// floor: the smallest the picture may go, as a share of full.
/** @returns {HandPace} */
export function createHand({ floor = 0.5 } = {}) {
  /** @type {number[]} */
  const times = [];
  let span = 0;
  // pace: what a frame is asked to take: the screen's sixtieth, or a slower pace found to be all there is.
  // down: the way down under way: where it began and what frames took there.
  // before: the size there was before the last step up, and up: how many windows ago that was.
  /** @type {HandState} */
  const s = { steady: 0, ceiling: 1, since: 0, climbed: false, resizes: 0, pace: SCREEN, down: null, wait: WAIT, left: 0, spell: SPELL, before: 0, up: Infinity };

  /**
   * @param {number[]} sorted
   * @param {number} quality
   * @returns {number | null}
   */
  function judge(sorted, quality) {
    // The mean, but for the two longest: a hitch is not a pace.
    const n = sorted.length - 2;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += sorted[i];
    mean /= n;
    /** @param {number} next */
    const change = (next) => {
      s.climbed = next > quality;
      s.resizes++;
      return next;
    };

    // An accepted pace is let go when frames come clearly faster, and tried again now and then.
    if (s.pace > SCREEN && (mean < s.pace * 0.8 || --s.left <= 0)) {
      if (mean < s.pace * 0.8) s.wait = WAIT;
      s.pace = SCREEN;
    }
    if (++s.since > s.spell) s.ceiling = 1;
    s.up++;

    if (mean > s.pace * LAGGING) {
      s.steady = 0;
      s.since = 0;
      // Slow within a few windows of a step up is that step's doing; later, it is something else's.
      if (s.climbed && s.up <= 3) {
        // The step up was a step too far: back to where it was. The next is tried half as far, and
        // the whole way up waits twice as long to open again.
        s.ceiling = (s.before + quality) / 2;
        s.spell = Math.min(s.spell * 2, 720);
        return change(s.before);
      }
      s.down ??= { from: quality, took: mean };
      // As far down as the slowness asks, were every millisecond spent on pixels. It never is, so this errs high.
      const next = Math.max(floor, quality * clamp(Math.sqrt(s.pace / mean), 0.6, 0.88));
      if (next < quality * 0.95) return change(next);
      // At the foot of the way down, and still slow. If all of it bought nothing, go back up it:
      // this is the pace here, and the picture there was is the one to keep.
      const { from, took } = s.down;
      s.down = null;
      if (quality < from * 0.8 && mean > took * HELPED) {
        s.pace = mean;
        s.left = s.wait;
        s.wait = Math.min(s.wait * 2, 1280);
        s.resizes++;
        s.climbed = false;
        return from;
      }
      return null;
    }
    if (s.down) {
      s.down = null;
      s.wait = WAIT;
    }
    // The way up is only for a machine keeping the screen's own pace with room to spare.
    if (s.pace === SCREEN && mean < s.pace * KEEPING) {
      if (++s.steady >= 5) {
        s.steady = 0;
        const next = Math.min(s.ceiling, quality * 1.16);
        if (next > quality * 1.05) {
          s.before = quality;
          s.up = 0;
          return change(next);
        }
      }
    } else s.steady = 0;
    return null;
  }

  return {
    state: s,
    // One frame took dt seconds at this quality. Returns the quality to change to, or null to stay.
    // judged: false keeps the count but decides nothing (the page hidden, the size set by hand).
    /**
     * @param {number} dt
     * @param {number} quality
     * @param {boolean} [judged]
     */
    frame(dt, quality, judged = true) {
      times.push(dt);
      span += dt;
      if (times.length < WINDOW && !(span >= LONG && times.length >= 20)) return null;
      const sorted = times.splice(0).sort((a, b) => a - b);
      span = 0;
      if (!judged) return null;
      return judge(sorted, quality);
    },
  };
}
