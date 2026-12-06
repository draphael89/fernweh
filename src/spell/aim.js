// Where the Cleave's line falls when it is aimed from the wing: straight ahead of the bird,
// through whatever stands in its way, with the floor a little under the height it flies at.
// The line begins where the ground ahead first rises past that height and ends where it has
// come back down on the far side, so the near mouth is the higher of the two and the rock
// leaves by the far one (src/world/cleave.js). Whether a fitted line may be cut is the
// planner's to say. Only two things are refused here, because no line can be fitted to ask it
// about: nothing ahead stands as high as the bird flies, or what does is wider at that height
// than one cut can cross.
import { CLEAVE } from '../world/cleave.js';

export const AIM = {
  under: 40,       // the floor lies this far below the bird, m
  clear: 3,        // but never lower than this above the ground under it: flown low, the bird is
                   // itself under such a floor and all the country ahead would stand above it
  dry: 2,          // and never lower than this above the sea
  ahead: 6000,     // how far ahead a mountain may stand and still be the one meant, m
  step: 8,         // the ground is asked this often along the way, m
  past: 3,         // the far end is carried on until the ground is this far below the near end, m
};

// at: [x, y, z]; yaw: the way the bird is heading. Returns { fit, from, to } with from and to
// as [x, z]. Where fit is false `why` says what was wanting, and from and to are there only if
// a line was found that is too long to cut.
export function fitLine(land, at, yaw, { under = AIM.under } = {}) {
  const ux = Math.sin(yaw), uz = -Math.cos(yaw);
  const point = (s) => [at[0] + ux * s, at[2] + uz * s];
  const n = Math.ceil((AIM.ahead + CLEAVE.longest) / AIM.step), way = [];
  for (let i = 0; i <= n; i++) way.push(point(i * AIM.step));
  const ground = land.query(way, 4, true).map((p) => p.h);
  const floor = Math.max(at[1] - under, ground[0] + AIM.clear, AIM.dry);

  // Ground standing above the floor, span by span in the order it is met. The first span tall
  // enough to be worth a cut is the one meant: a hummock on the way to a mountain is passed over.
  const last = Math.floor(AIM.ahead / AIM.step);
  let open = -1, top = 0;
  for (let i = 0; i <= n; i++) {
    if (open < 0) {
      if (i > last) break;
      if (ground[i] > floor) { open = i; top = ground[i]; }
      continue;
    }
    top = Math.max(top, ground[i]);
    const length = (i - open) * AIM.step;
    if (ground[i] > ground[open] - AIM.past) {
      if (length < CLEAVE.longest && i < n) continue;
      return { fit: false, why: 'Too wide to cut through this low. Fly higher', from: point(open * AIM.step), to: point(i * AIM.step) };
    }
    if (top - ground[open] >= CLEAVE.least + 2) {
      return { fit: true, from: point(open * AIM.step), to: point(open * AIM.step + Math.max(length, CLEAVE.shortest)) };
    }
    open = -1;
  }
  return { fit: false, why: 'Nothing stands in your way at this height' };
}
