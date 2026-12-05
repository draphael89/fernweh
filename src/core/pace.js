// How big a picture this machine can keep up with (docs/mobile.md, judged by tools/pace.mjs). It is
// told how long each frame took and says when the picture should be drawn smaller or larger. Every
// change rebuilds every drawing surface, which is a hitch of its own.
//
// A desk is paced as it always was: eighty frames at a time, by the one in the middle, a seventh off
// when that is slow and a sixth back after a steady spell.
//
// In the hand it is paced more closely, because a phone has more pixels than it can draw and a
// screen that shows every late frame twice:
//   by the mean, since frames that take turns at one refresh and two have a middle that says "fine";
//   in as few steps down as the slowness asks, judged every second and a half when frames are slow;
//   and a way down that bought nothing is taken back whole. Where the screen itself sets the pace
//   (a phone saving its battery shows thirty a second however little is drawn), or the wait is not
//   for pixels at all, a smaller picture is only a worse one.
const SCREEN = 1 / 60;       // the pace asked of every machine, in seconds a frame
const WINDOW = 80;           // frames judged together
const LONG = 1.4;            // in the hand: or this many seconds of them, where frames are slow
const SLOW = 1.06, QUICK = 1.015;   // in the hand: one frame in sixteen late is slow, one in sixty is not
const HELPED = 0.92;         // a way down that leaves frames taking more than this of what they took did nothing
const WAIT = 20;             // windows before an accepted pace is tried again; doubled each time it holds
const SPELL = 45;            // windows after a step down before the way up is open again

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// floor: the smallest the picture may go, as a share of full. hand: paced as in the hand.
export function createPace({ floor = 0.5, hand = false } = {}) {
  const times = [];
  let span = 0;
  // pace: what a frame is asked to take: the screen's sixtieth, or a slower pace found to be all there is.
  // down: the way down under way: where it began and what frames took there.
  // before: the size there was before the last step up, and up: how many windows ago that was.
  const s = { steady: 0, ceiling: 1, since: 0, climbed: false, resizes: 0, pace: SCREEN, down: null, wait: WAIT, left: 0, spell: SPELL, before: 0, up: Infinity };

  function desk(sorted, quality) {
    const typical = sorted[40];
    let next = quality;
    if (++s.since > 45) s.ceiling = 1;
    if (typical > 0.0215) {
      if (s.climbed) s.ceiling = quality * 0.96;
      next = Math.max(floor, quality * 0.85);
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
  }

  function inHand(sorted, quality) {
    // The mean, but for the two longest: a hitch is not a pace.
    const n = sorted.length - 2;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += sorted[i];
    mean /= n;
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

    if (mean > s.pace * SLOW) {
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
    if (s.pace === SCREEN && mean < s.pace * QUICK) {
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
    // judge: false keeps the count but decides nothing (the page hidden, the size set by hand).
    frame(dt, quality, judge = true) {
      times.push(dt);
      span += dt;
      if (times.length < WINDOW && !(hand && span >= LONG && times.length >= 20)) return null;
      const sorted = times.splice(0).sort((a, b) => a - b);
      span = 0;
      if (!judge) return null;
      return hand ? inHand(sorted, quality) : desk(sorted, quality);
    },
  };
}
