// The sandbox's hand on the Cleave (?sandbox). Hold B on the wing and the cut is marked
// straight ahead (src/spell/aim.js) while the world all but stops; let go and it is cast: the
// cleft at once, its rock out of the far mouth as slabs, and the heap written into the land
// when the last of them has come down (src/world/cleave.js, src/world/edits.js). U takes the
// last cut back, or leaves a mark that has not been cast. The cut is planned once, as the
// aiming starts, and never in the frame of the cast: the first plan in fresh country is slow.
import { edits } from '../world/edits.js';
import { planCleave, landsAt } from '../world/cleave.js';
import { SlabView } from '../render/slab-view.js';
import { SeamView } from '../render/seam-view.js';
import { fitLine } from './aim.js';

export const KEYS = { mark: 'KeyB', back: 'KeyU' };
// How much of real time the loop lets through while a cut is being marked.
export const NEAR_STOP = 1 / 20;
const FULL = 'This world can hold no more cuts. U takes the last one back';

// bird(): the bird as it is now, { pos: [x, y, z], yaw }. free(): whether a cut may be marked
// or cast at this moment. drop(): lets go unread whatever the mouse has moved. say(line) and
// toast(text) are the game's own two ways of speaking.
export function createSandbox({ gl, land, renderer, bird, free, drop, say, toast }) {
  // Made now, so that its shader is not built in the frame of the first cast.
  const slabs = new SlabView(gl);
  renderer.solids.push(slabs);
  const seam = new SeamView(gl);
  renderer.veils.push(seam);
  let tick = 0;            // the game's ticks, counted only while the world itself moves
  let aim = null;          // the cut being marked: { line, plan, version }
  let held = 0;            // how long it has been held, by the clock on the wall, s
  let asked = 0;           // when the loop last asked for the rate
  let greeted = false;
  const falling = [];      // casts whose rock is still on its way: { id, plan, rock, at, lands }

  function planned() {
    const b = bird(), line = fitLine(land, b.pos, b.yaw);
    const plan = !edits.room(2) ? { ok: false, why: FULL }
      : line.fit ? planCleave(land, line.from, line.to) : { ok: false, why: line.why };
    return { line, plan, version: edits.version };
  }
  const words = () => (aim.plan.ok ? 'Let go of B to cut  ·  U to leave it' : aim.plan.why);

  function mark() {
    if (aim || !free()) return false;
    aim = planned();
    held = 0;
    seam.beat = 0;
    seam.show(aim.line, aim.plan);
    say(words());
    return true;
  }

  function leave() {
    if (!aim) return false;
    aim = null;
    seam.hide();
    drop();
    return true;
  }

  function cast() {
    if (!aim) return null;
    let { line, plan, version } = aim;
    aim = null;
    seam.hide();
    drop();
    if (!free()) return null;
    // The land has changed since the mark was made (an earlier heap came down): the same line,
    // the one the mark showed, is asked about again.
    if (plan.ok && version !== edits.version) plan = planCleave(land, line.from, line.to);
    // A tap of B shows its reason for no longer than the tap: say it again where it will stay.
    if (!plan.ok) {
      toast(plan.why);
      return null;
    }
    const made = edits.cast([plan.cleft], [plan.heap]);
    if (!made) {
      toast(FULL);
      return null;
    }
    const fall = { id: made.id, plan, rock: slabs.add(plan, tick), at: tick, lands: landsAt(plan) };
    falling.push(fall);
    return fall;
  }

  function land_(fall) {
    edits.settle(fall.id);
    slabs.remove(fall.rock);
    falling.splice(falling.indexOf(fall), 1);
  }

  // The last cut taken back, with whatever of its rock was still in the air.
  function back() {
    if (aim) return leave();
    if (!free()) return false;
    const undone = edits.undo();
    if (!undone) {
      toast('There is no cut to take back');
      return false;
    }
    const fall = falling.find((f) => f.id === undone.id);
    if (fall) {
      slabs.remove(fall.rock);
      falling.splice(falling.indexOf(fall), 1);
    }
    toast('The last cut is taken back');
    return true;
  }

  // Every cut taken back at once: the land as it was made.
  function reset() {
    leave();
    for (const fall of falling.splice(0)) slabs.remove(fall.rock);
    edits.clear();
  }

  addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === KEYS.mark) mark();
    else if (e.code === KEYS.back) back();
    else if (e.code === 'Escape') leave();
  });
  addEventListener('keyup', (e) => { if (e.code === KEYS.mark) cast(); });
  // A window that loses the keys never hears B let go.
  addEventListener('blur', leave);
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });

  return {
    mark, cast, back, leave, reset,
    get aiming() { return !!aim; },
    get aim() { return aim; },
    get falling() { return falling; },
    get tick() { return tick; },
    slabs, seam,
    // Asked every frame by the loop: how much of real time to let through. A mark does not
    // outlive the moment it could be cast in (a sheet opened over it, a body changed).
    rate() {
      if (aim && !free()) leave();
      // The mark moves by the clock on the wall, the world being all but stopped under it. A
      // page that is stepped by hand never asks, so there it holds still.
      const now = performance.now();
      if (aim) {
        seam.beat = held += Math.min(now - asked, 100) / 1000;
        // While a cut is being marked the mouse is not the bird's.
        drop();
      }
      asked = now;
      return aim ? NEAR_STOP : 1;
    },
    // Once for each tick the world itself takes. Returns the line to say, if there is one.
    each() {
      tick++;
      slabs.tick = tick;
      for (const fall of [...falling]) if (tick - fall.at >= fall.lands) land_(fall);
      if (!greeted && free()) {
        greeted = true;
        toast('Sandbox  ·  hold B to cut the land ahead  ·  U takes it back');
      }
      return aim ? words() : null;
    },
  };
}
