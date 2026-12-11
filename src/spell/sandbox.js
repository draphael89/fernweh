// The sandbox's blade (?sandbox). Hold the right mouse button, or B, on the wing: time slows
// almost to a stop and the point of the blade comes up on the picture. Drag across the land
// with the left button and a cut is marked where the stroke lay (src/spell/stroke.js,
// src/world/cleave.js); it waits there, burning. Mark as many as wanted. Let time go, and after
// a breath they break in the order they were drawn: the land opens at once, its rock is thrown
// out and comes down as a heap (src/world/edits.js). U takes back a stroke, then a waiting cut,
// then the last cut made. A stroke is fitted to the land while it is drawn and never in the
// frame it breaks, except where an earlier break has changed the ground under it.
import { clamp } from '../core/math.js';
import { edits } from '../world/edits.js';
import { planCleave, planning, landsAt } from '../world/cleave.js';
import { planRockfall, createRockfall, stepRockfall } from '../world/rockfall.js';
import { shock, shockAt, SHOCK } from '../world/shock.js';
import { seaRend, seaRendSurfaceAt } from '../world/sea-rend.js';
import { skyRend } from '../world/sky-rend.js';
import { setGustExtra } from '../world/gust.js';
import { SlabView } from '../render/slab-view.js';
import { BladeView, cutOf, seaCutOf, skyCutOf, alongOf, SEEN, INK } from '../render/blade-view.js';
import { fitStroke, strike, onPicture } from './stroke.js';
import { buildRend, strokeForce, REND } from './rend.js';

export const KEYS = { hold: 'KeyB', back: 'KeyU' };
// How much of real time the loop lets through while time is held.
export const NEAR_STOP = 1 / 20;
// The blade's own times are by the clock on the wall, in seconds: the world is all but stopped.
export const BLADE = {
  slow: 0.16,              // how long time takes to slow, and to be seen held
  click: 0.022,            // a stroke shorter than this much of the picture's height is a click
  scars: 8,                // how many cuts can wait at once
  think: 0.045,            // how often a stroke being drawn is fitted to the land again
  rest: 0.5,               // how often the point of the blade asks what it lies on while it does not move
  breath: 0.14,            // from letting time go to the first cut breaking
  between: [0.15, 0.07],   // from one break to the next: with two waiting, with all eight
  freeze: [0.12, 0.045],   // how long the world stands still at the first break, and at each after
  glare: [0.3, 0.08],      // how far the whole picture whitens at each
  inkGap: 0.5,             // two frames of ink are never closer than this
  fade: 0.2,               // how long the blade takes to leave the picture when it is put away
};
const FULL = 'This world can hold no more cuts. U takes the last one back';
const MANY = `No more than ${BLADE.scars} cuts can wait. Let time go`;

// free(): whether the blade may be out at this moment. drop(): lets go unread whatever the mouse
// has moved. say(line) and toast(text) are the game's own two ways of speaking. feel(name, data)
// and sound(name, data) are the game's eye and ear. calm: no frame of ink and no glare.
export function createSandbox({ gl, canvas, land, renderer, free, drop, say, toast, feel = () => {}, sound = () => {}, startle = () => {}, pushBird = () => {}, time = () => 0, wind = () => [0, 0], calm = false, greet = true }) {
  // Made now, so that no shader is built in the frame of the first stroke or the first break.
  setGustExtra(shockAt);
  land.setSurfaceHook?.((x, z, h) => seaRendSurfaceAt(x, z, time(), h));
  const slabs = new SlabView(gl);
  renderer.solids.push(slabs);
  const blade = new BladeView(gl, () => scene());
  renderer.veils.push(blade);
  renderer.overlays.push(blade.overlay());

  let tick = 0;              // the game's ticks, counted only while the world itself moves
  let clock = 0;             // the blade's clock
  let asked = 0;             // when the loop last asked for the rate
  const holders = new Set(); // what holds time: 'mouse', 'key'
  let was = false;           // whether the blade was out a frame ago
  let slow = 0;              // how far time is slowed, 0 to 1
  let shown = 0;             // how far the blade is seen, 0 to 1
  let frozen = 0;            // the world stands still until the clock reads this
  let cursor = [0.5, 0.5];   // the point of the blade on the picture, [u, v] with v downward
  let hover = false;         // whether it lies on land
  let looked = -1;           // when that was last asked
  let lookedAt = null;       // and where the point of the blade then was
  let stroke = null;         // the stroke being drawn: { a, pin, line, plan, cut, b, thought, version }
  const scars = [];          // cuts that wait: { line, plan, cut, at, version }
  let breaking = null;       // time let go: { queue, next, n, of }
  const falling = [];        // breaks whose rock is still in the air: { id, plan, rock, sim, at, lands }
  const broken = [];         // breaks still seen as light: { cut, at }
  const arrivals = [];       // travelling shock fronts yet to reach the eye
  const pendingRuns = [];    // ordered secondary media breaks for a single multi-media stroke
  let lastArrival = null;
  let lastBreakOrder = [];   // [{ medium, t, clock }] for the most recent multi-media stroke
  let impactCd = 0;          // ticks before the next rock-impact rumble plays
  let ink = null;            // the frame of ink: { lines, halves, at }
  let inkAt = -9;
  let glare = 0;
  let after = 0;             // the glare that follows the frame of ink
  // Unbound says its own keys (and lists the blade's on its card), so it asks for no greeting.
  let greeted = !greet;

  const locked = () => document.pointerLockElement === canvas;
  const out = () => holders.size > 0 && !breaking && free();
  const waiting = () => (breaking ? breaking.queue : scars);

  // Where a stroke began, on the picture as it is now: it began on a place in the world, and
  // the eye has drifted a little since.
  const startOf = () => (stroke.pin && blade.eye && onPicture(blade.eye, blade.aspect, stroke.pin)) || stroke.a;

  function scene() {
    if (shown <= 0 && !scars.length && !breaking && !broken.length && !ink) return null;
    return {
      clock, held: shown,
      cursor: shown > 0 ? cursor : null,
      from: stroke ? startOf() : null,
      stroking: !!stroke,
      onLand: stroke?.plan ? stroke.plan.ok : hover,
      mark: stroke?.cut || null,
      scars: waiting().map((s) => ({ cut: s.cut, age: clock - s.at })),
      broken: broken.map((b) => ({ cut: b.cut, age: clock - b.at })),
      ink: ink && { lines: ink.lines, halves: ink.halves, flip: clock - ink.at < SEEN.ink / 2 ? 0 : 1 },
    };
  }

  // A cut as the picture is told of it, with the ground along it as it stands now.
  const shownAs = (line, plan) => {
    const [from, to] = plan.ok ? [plan.cleft.a, plan.cleft.b] : [line.from, line.to];
    return cutOf(line, plan, land.query(alongOf(from, to), 4, true).map((g) => g.h));
  };

  // The stroke as it now lies is fitted to the land, and the cut it would make is planned: the
  // fit in one frame and the plan in those that follow, a try to a frame, so that a stroke that
  // must be cut short of something costs no frame more than one try. The mark shown is the last
  // plan finished. `now` finishes it at once.
  function think(now = false) {
    if (!stroke || !blade.eye) return;
    const a = startOf(), b = cursor;
    const stale = !stroke.b || stroke.b[0] !== b[0] || stroke.b[1] !== b[1] || stroke.version !== edits.version;
    if (stale && (now || (!stroke.making && clock - stroke.thought >= BLADE.think))) {
      Object.assign(stroke, { thought: clock, b: [...b], version: edits.version, making: null });
      const settle = (line, plan, rend = null, cutOverride = null) => Object.assign(stroke, {
        line, plan, rend,
        cut: cutOverride || (line && plan ? shownAs(line, plan) : null),
      });
      if (Math.hypot((b[0] - a[0]) * blade.aspect, b[1] - a[1]) < BLADE.click) settle(null, null);
      else {
        const dur = Math.max(clock - (stroke.began ?? clock), 0.04);
        const force = strokeForce(a, b, blade.aspect, dur);
        const rend = buildRend(land, blade.eye, blade.aspect, a, b, { force, allowBreach: true });
        const landRun = rend.landRun;
        const seaRuns = rend.runs.filter((r) => r.medium === 'sea');
        const skyRuns = rend.runs.filter((r) => r.medium === 'sky');
        const line = landRun ? { from: landRun.from, to: landRun.to, crossedCrest: landRun.crossedCrest } : null;
        if (!landRun && seaRuns.length) {
          if (scars.length >= BLADE.scars) settle(null, { ok: false, why: MANY }, rend);
          else settle(seaRuns[0], { ok: true, medium: 'sea', seaRuns, skyRuns, force }, rend, seaCutOf(seaRuns[0], force));
        } else if (!landRun && skyRuns.length) {
          if (scars.length >= BLADE.scars) settle(null, { ok: false, why: MANY }, rend);
          else settle(skyRuns[0], { ok: true, medium: 'sky', skyRuns, force }, rend, skyCutOf(skyRuns[0], force));
        } else if (!landRun) {
          settle(null, { ok: false, why: 'Draw the cut across the land' }, rend);
        } else if (scars.length >= BLADE.scars) settle(line, { ok: false, why: MANY }, rend);
        else if (!edits.room(4 * (scars.length + 1))) settle(line, { ok: false, why: FULL }, rend);
        else stroke.making = { line, rend, plan: planning(land, line.from, line.to, { dig: true, trim: true, split: true, force, allowBreach: true }), settle };
      }
      if (!now) return;
    }
    const making = stroke.making;
    if (!making) return;
    while (!making.plan.step() && now);
    if (!making.plan.result) return;
    stroke.making = null;
    making.settle(making.line, making.plan.result, making.rend);
  }

  // What the point of the blade lies on. Each asking waits on the graphics card, so a point
  // that has not moved asks again only now and then, for what the eye's own drift has changed.
  function look() {
    if (!blade.eye || clock - looked < BLADE.think) return;
    const moved = !lookedAt || lookedAt[0] !== cursor[0] || lookedAt[1] !== cursor[1];
    if (!moved && clock - looked < BLADE.rest) return;
    looked = clock;
    lookedAt = [...cursor];
    const under = strike(land, blade.eye, blade.aspect, [cursor])[0].kind;
    hover = under === 'land' || under === 'sea' || under === 'sky';
  }

  function hold(who) {
    if (!free()) return false;
    holders.add(who);
    return true;
  }

  function release(who) {
    if (!holders.delete(who) || holders.size) return;
    letGo();
  }

  // The left button goes down: a stroke begins, on the place in the world under the point.
  function press() {
    if (!out() || stroke) return false;
    const under = blade.eye ? strike(land, blade.eye, blade.aspect, [cursor])[0] : { kind: 'sky' };
    stroke = { a: [...cursor], pin: under.at ? [under.at[0], under.y, under.at[1]] : null, began: clock, thought: -1 };
    return true;
  }

  // And comes up: the stroke is a cut that waits, if it can be one.
  function lift() {
    if (!stroke) return false;
    think(true);
    const { line, plan, cut, rend } = stroke;
    stroke = null;
    if (!plan) return false;          // a click
    if (!plan.ok) {
      toast(plan.why);
      return false;
    }
    scars.push({ line, plan, cut, rend, force: rend?.force ?? 1, at: clock, version: edits.version });
    sound('groundSlash', { heavy: false });
    return true;
  }

  // Time is let go: every cut that waits will break, in the order they were drawn.
  function letGo() {
    lift();
    drop();
    if (!scars.length || !free()) {
      scars.length = 0;
      return;
    }
    const queue = scars.splice(0);
    breaking = { queue, next: clock + BLADE.breath, n: 0, of: queue.length };
  }

  // The blade put away with nothing cut.
  function sheathe() {
    const had = holders.size > 0 || !!stroke || scars.length > 0 || !!breaking;
    holders.clear();
    stroke = null;
    scars.length = 0;
    breaking = null;
    if (had) drop();
    return had;
  }

  function breakNext() {
    const scar = breaking.queue.shift(), first = breaking.n++ === 0;
    const force = scar.force ?? 1;
    const gap = BLADE.between[0] + (BLADE.between[1] - BLADE.between[0]) * clamp((breaking.of - 2) / (BLADE.scars - 2), 0, 1);
    breaking.next = clock + gap;
    if (first) {
      // Time comes back with the first break, behind the frame of ink.
      slow = 0;
      shown = 0;
    }

    const addSeaRun = (r, nowT, f = force) => {
      const m = [(r.from[0] + r.to[0]) * 0.5, (r.from[1] + r.to[1]) * 0.5];
      const d = Math.max(-land.query([m], 8, false)[0].h, 4);
      seaRend.add(r.from, r.to, nowT, f, d);
    };
    const addSkyRun = (r, nowT, f = force) => {
      skyRend.add(r.from, r.to, nowT, f, wind());
    };

    const triggerBeat = (primaryCut, primaryFrom, primaryTo, f, volScale = 0.5) => {
      broken.push({ cut: primaryCut, at: clock });
      const fScale = clamp(0.88 + 0.10 * f, 0.88, 1.04);
      frozen = Math.max(frozen, clock + BLADE.freeze[first ? 0 : 1] * fScale);
      if (!calm) {
        if (first && clock - inkAt >= BLADE.inkGap) {
          const all = [primaryCut, ...breaking.queue.map((s) => s.cut)].slice(0, INK);
          ink = { at: clock, lines: all.map((c) => c.uLine), halves: all.map((c) => c.uHalf) };
          inkAt = clock;
        }
        if (ink) after = Math.max(after, BLADE.glare[first ? 0 : 1]);
        else glare = Math.max(glare, BLADE.glare[first ? 0 : 1]);
      }
      const eye = blade.eye, mid = [(primaryFrom[0] + primaryTo[0]) / 2, (primaryFrom[1] + primaryTo[1]) / 2];
      const dx = eye ? mid[0] - eye.pos[0] : 0, dz = eye ? mid[1] - eye.pos[2] : 0, far = Math.hypot(dx, dz);
      const near = clamp(1 - far / 4500, 0, 1);
      shock.add(primaryFrom, primaryTo, time(), f * 0.85);
      if (!calm) feel('cleave', { strength: 0.08 + 0.06 * near, first });
      arrivals.push({ a: [...primaryFrom], b: [...primaryTo], tick0: tick, force: f * 0.8, near, first, speed: SHOCK.speed });
      sound('groundSlash', { heavy: true });
      sound('thud', { strength: clamp(0.38 + 0.36 * near * f, 0.22, 0.85) });
      sound('thunder', { distance: far, pan: eye && far > 1 ? clamp((dx * eye.right[0] + dz * eye.right[2]) / far, -1, 1) : 0, size: clamp(volScale * f, 0.35, 1) });
    };

    // Sea-only or sea+sky stroke (no land edits).
    if (scar.plan?.medium === 'sea') {
      const seaRuns = scar.plan.seaRuns || [scar.line];
      const skyRuns = scar.plan.skyRuns || [];
      const nowT = time();
      lastBreakOrder = [];
      for (const r of seaRuns) { addSeaRun(r, nowT, force); lastBreakOrder.push({ medium: 'sea', t: nowT, clock }); }
      triggerBeat(scar.cut, seaRuns[0].from, seaRuns[0].to, force, 0.5);
      for (let i = 0; i < skyRuns.length; i++) {
        pendingRuns.push({ atClock: clock + 0.09 * (i + 1), medium: 'sky', run: skyRuns[i], force });
      }
      if (!breaking.queue.length) breaking = null;
      return;
    }

    // Sky-only stroke: tears a drifting cloud rift & clear-sky condensation shear; never saved.
    if (scar.plan?.medium === 'sky') {
      const skyRuns = scar.plan.skyRuns || [scar.line];
      const nowT = time();
      lastBreakOrder = [];
      for (const r of skyRuns) { addSkyRun(r, nowT, force); lastBreakOrder.push({ medium: 'sky', t: nowT, clock }); }
      triggerBeat(scar.cut, skyRuns[0].from, skyRuns[0].to, force * 0.85, 0.45);
      if (!breaking.queue.length) breaking = null;
      return;
    }

    // Land stroke (which may ALSO have crossed sea and/or sky along the same stroke, broken in draw order!).
    const plan = scar.version === edits.version ? scar.plan : planCleave(land, scar.line.from, scar.line.to, { dig: true, trim: true, split: true, force, allowBreach: true });
    const cut = plan === scar.plan ? scar.cut : plan.ok ? shownAs(scar.line, plan) : null;
    if (plan.ok && !plan.rockfall) planRockfall(land, plan);
    const nowEdits = plan.ok ? (plan.now || [plan.cleft]) : [];
    const laterEdits = plan.ok ? (plan.later || [plan.heap]) : [];
    const made = plan.ok ? edits.cast(nowEdits, laterEdits) : null;
    const allRuns = scar.rend?.runs || [];
    const landU0 = scar.rend?.landRun?.u0 ?? 0.5;
    const beforeSea = allRuns.filter((r) => r.medium === 'sea' && r.u0 <= landU0);
    const afterRuns = allRuns.filter((r) => (r.medium === 'sea' && r.u0 > landU0) || r.medium === 'sky').sort((a, b) => a.u0 - b.u0);
    const nowT = time();
    lastBreakOrder = [];
    for (const sr of beforeSea) {
      addSeaRun(sr, nowT, force);
      broken.push({ cut: seaCutOf(sr, force), at: clock });
      lastBreakOrder.push({ medium: 'sea', t: nowT, clock });
    }
    if (made) {
      lastBreakOrder.push({ medium: 'land', t: nowT + (beforeSea.length ? 0.001 : 0), clock });
      for (let i = 0; i < afterRuns.length; i++) {
        pendingRuns.push({ atClock: clock + 0.08 * (i + 1), medium: afterRuns[i].medium, run: afterRuns[i], force });
      }
      const sim = createRockfall(plan, tick);
      falling.push({ id: made.id, plan, sim, rock: slabs.add(plan, tick, sim), at: tick, lands: landsAt(plan) });
      broken.push({ cut, at: clock });
      const fScale = clamp(0.88 + 0.10 * force, 0.88, 1.04);
      frozen = Math.max(frozen, clock + BLADE.freeze[first ? 0 : 1] * fScale);
      if (!calm) {
        if (first && clock - inkAt >= BLADE.inkGap) {
          const all = [cut, ...breaking.queue.map((s) => s.cut)].slice(0, INK);
          ink = { at: clock, lines: all.map((c) => c.uLine), halves: all.map((c) => c.uHalf) };
          inkAt = clock;
        }
        // The frame of ink is two tones and no third: the glare waits for it to pass.
        if (ink) after = Math.max(after, BLADE.glare[first ? 0 : 1]);
        else glare = Math.max(glare, BLADE.glare[first ? 0 : 1]);
      }
      // How near the eye it broke, and to which side.
      const eye = blade.eye, mid = [(cut.uLine[0] + cut.uLine[2]) / 2, (cut.uLine[1] + cut.uLine[3]) / 2];
      const dx = eye ? mid[0] - eye.pos[0] : 0, dz = eye ? mid[1] - eye.pos[2] : 0, far = Math.hypot(dx, dz);
      const near = clamp(1 - far / 4500, 0, 1);
      // Emit one shared shock front (travels at SHOCK.speed = 600 m/s through grass, water, air, and camera).
      shock.add(plan.cleft.a, plan.cleft.b, time(), force);
      // Crisp immediate seismic snap at break; the main airborne shock wall hits when the front reaches the eye.
      if (!calm) feel('cleave', { strength: 0.08 + 0.06 * near, first });
      arrivals.push({ a: [...plan.cleft.a], b: [...plan.cleft.b], tick0: tick, force, near, first, speed: SHOCK.speed });
      // Ground rumble arrives first; the air crack and rolling thunder follow by true distance.
      sound('groundSlash', { heavy: true });
      sound('thud', { strength: clamp(0.45 + 0.4 * near * force, 0.3, 0.9) });
      sound('thunder', { distance: far, pan: eye && far > 1 ? clamp((dx * eye.right[0] + dz * eye.right[2]) / far, -1, 1) : 0, size: clamp(plan.volume / 1.2e6, 0.35, 1) });
      startle(mid[0], mid[1], 650 + 300 * force);
    } else if (first) {
      toast(plan.ok ? FULL : plan.why);
    }
    if (!breaking.queue.length) breaking = null;
  }

  function landed(fall) {
    edits.settle(fall.id);
    slabs.remove(fall.rock);
    falling.splice(falling.indexOf(fall), 1);
    sound('thud', { strength: 0.9 });
    feel('cleave', { strength: 0.2, landing: true });
  }

  // A stroke left, or the last waiting cut, or the last cut made with whatever of its rock was
  // still in the air: whichever there is, in that order.
  function back() {
    if (stroke) {
      stroke = null;
      return true;
    }
    if (scars.length) {
      scars.pop();
      return true;
    }
    if (breaking || !free()) return false;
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
    broken.length = 0;
    toast('The last cut is taken back');
    return true;
  }

  // Every cut taken back at once: the land as it was made.
  function reset() {
    sheathe();
    for (const fall of falling.splice(0)) slabs.remove(fall.rock);
    broken.length = 0;
    arrivals.length = 0;
    pendingRuns.length = 0;
    lastArrival = null;
    lastBreakOrder = [];
    shock.clear();
    seaRend.clear();
    skyRend.clear();
    ink = null;
    edits.clear();
    seaRend.syncEdits();
  }

  // One frame of the blade's own time, `ms` long by the clock on the wall.
  function frame(ms) {
    const dt = clamp(ms, 0, 100) / 1000;
    clock += dt;
    // The blade does not outlive the moment it could be used in (a sheet opened, a body changed).
    if (!free()) sheathe();
    const isOut = out();
    if (isOut !== was) {
      was = isOut;
      // With the mouse held by the page there is no pointer to begin from: the point comes up
      // in the middle of the picture.
      if (isOut && locked()) cursor = [0.5, 0.5];
      canvas.style.cursor = isOut ? 'none' : '';
      looked = -1;
    }
    // Time stays held through the breath before the first break.
    const held = isOut || (breaking && breaking.n === 0);
    const ease = (v, to, over) => (over <= 0 ? to : v + (to - v) * (1 - Math.exp(-dt / over)));
    slow = held ? ease(slow, 1, BLADE.slow / 3) : ease(slow, 0, BLADE.fade / 3);
    shown = held ? ease(shown, 1, BLADE.slow / 3) : ease(shown, 0, BLADE.fade / 3);
    if (!held && slow < 0.004) slow = 0;
    if (!held && shown < 0.004) shown = 0;
    if (isOut) {
      // While the blade is out the mouse is not the bird's.
      drop();
      if (stroke) think();
      else look();
    }
    while (breaking && clock >= breaking.next) breakNext();
    while (pendingRuns.length && clock >= pendingRuns[0].atClock) {
      const pr = pendingRuns.shift(), nowT = time();
      if (pr.medium === 'sea') {
        const m = [(pr.run.from[0] + pr.run.to[0]) * 0.5, (pr.run.from[1] + pr.run.to[1]) * 0.5];
        const d = Math.max(-land.query([m], 8, false)[0].h, 4);
        seaRend.add(pr.run.from, pr.run.to, nowT, pr.force, d);
        broken.push({ cut: seaCutOf(pr.run, pr.force), at: clock });
      } else if (pr.medium === 'sky') {
        skyRend.add(pr.run.from, pr.run.to, nowT, pr.force, wind());
        broken.push({ cut: skyCutOf(pr.run, pr.force), at: clock });
      }
      lastBreakOrder.push({ medium: pr.medium, t: nowT, clock });
    }
    glare = Math.max(0, glare - dt * 1.6);
    if (ink && clock - ink.at >= SEEN.ink) {
      ink = null;
      glare = Math.max(glare, after);
      after = 0;
    }
    while (broken.length && clock - broken[0].at > Math.max(SEEN.heat, SEEN.dust)) broken.shift();
  }

  // How much of real time the world is let have now.
  const scale = () => (clock < frozen ? 0 : 1 + (NEAR_STOP - 1) * slow);

  const words = () => {
    if (stroke?.plan) return stroke.plan.ok ? 'Let go of the button to mark the cut' : stroke.plan.why;
    if (stroke) return 'Drag across the land';
    const n = scars.length;
    return n ? `${n} cut${n > 1 ? 's' : ''} marked  ·  let time go and ${n > 1 ? 'they break' : 'it breaks'}  ·  U takes one back`
      : 'Drag across the land with the left button to cut it';
  };

  // The point of the blade follows the mouse: by how far it moved when the page holds the
  // pointer, and to where it is when it does not.
  const place = (e) => {
    const r = canvas.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) cursor = [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)];
  };
  addEventListener('mousemove', (e) => {
    if (!locked()) return place(e);
    if (!out()) return;
    const r = canvas.getBoundingClientRect();
    cursor = [clamp(cursor[0] + e.movementX / Math.max(r.width, 1), 0.004, 0.996), clamp(cursor[1] + e.movementY / Math.max(r.height, 1), 0.004, 0.996)];
  }, true);
  // Heard before the game hears them: with the blade in hand the right button is not a dive
  // and the left is not a wingbeat.
  addEventListener('mousedown', (e) => {
    if (e.target !== canvas) return;
    if (e.button === 2) {
      if (!hold('mouse')) return;
    } else if (e.button === 0 && out()) {
      if (!locked()) place(e);
      press();
    } else return;
    e.stopPropagation();
    e.preventDefault();
  }, true);
  addEventListener('mouseup', (e) => {
    if (e.button === 2) release('mouse');
    else if (e.button === 0) lift();
  }, true);
  addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target?.closest?.('input, textarea')) return;
    if (e.code === KEYS.hold) hold('key');
    else if (e.code === KEYS.back) back();
    else if (e.code === 'Escape') sheathe();
  });
  addEventListener('keyup', (e) => { if (e.code === KEYS.hold) release('key'); });
  // A window that loses the keys never hears a button let go.
  addEventListener('blur', sheathe);
  document.addEventListener('visibilitychange', () => { if (document.hidden) sheathe(); });

  return {
    hold, release, press, lift, back, sheathe, reset,
    // The point of the blade put somewhere by hand, for judging.
    moveTo(u, v) { cursor = [u, v]; },
    get out() { return out(); },
    get held() { return holders.size > 0; },
    get stroke() { return stroke; },
    get scars() { return scars; },
    get breaking() { return breaking; },
    get falling() { return falling; },
    get broken() { return broken; },
    get ink() { return ink; },
    get cursor() { return cursor; },
    get hover() { return hover; },
    get tick() { return tick; },
    get clock() { return clock; },
    get slow() { return slow; },
    get shown() { return shown; },
    get scale() { return scale(); },
    // How far the whole picture is whitened by a break.
    get glare() { return glare; },
    get shock() { return shock; },
    get seaRend() { return seaRend; },
    get skyRend() { return skyRend; },
    get lastArrival() { return lastArrival; },
    get lastBreakOrder() { return lastBreakOrder; },
    slabs, blade,
    // Asked every frame by the loop: how much of real time to let through.
    rate() {
      const now = performance.now();
      frame(asked ? now - asked : 0);
      asked = now;
      return scale();
    },
    // The same frame taken by hand, on a page that is stepped: the loop never asks there.
    advance(ms = 1000 / 60) {
      frame(ms);
      return scale();
    },
    // Once for each tick the world itself takes. Returns the line to say, if there is one.
    each() {
      tick++;
      slabs.tick = tick;
      const nowT = time();
      shock.prune(nowT);
      seaRend.step(nowT, 1 / 120);
      skyRend.step(nowT);
      if (impactCd > 0) impactCd--;
      const eyePos = blade.eye?.pos;
      // Step deterministic rigid-body rockfalls (zero land.query calls inside ticks).
      for (const fall of [...falling]) {
        if (fall.sim) {
          const evs = stepRockfall(fall.sim);
          if (evs.length) {
            let best = 0;
            for (const ev of evs) {
              if (ev.water) seaRend.addSplash(ev.x, ev.z, nowT, clamp(ev.impulse / 42, 0.4, 2.5));
              else best = Math.max(best, ev.impulse);
            }
            if (best > 28 && impactCd <= 0) {
              sound('thud', { strength: clamp(best / 110, 0.2, 0.85) });
              impactCd = 18;
            }
          }
          // Near-miss flying boulders push the bird's air gently without damaging it.
          if (eyePos && !calm) {
            for (let i = 0; i < fall.sim.bodies.length; i++) {
              const b = fall.sim.bodies[i];
              if (!b.active || b.asleep) continue;
              const dx = eyePos[0] - b.x, dy = eyePos[1] - b.y, dz = eyePos[2] - b.z;
              const reach = b.radius + 34;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 > 1e-2 && d2 < reach * reach) {
                const d = Math.sqrt(d2), push = (1 - d / reach) * 6.5;
                pushBird(dx / d * push + b.vx * 0.04, Math.max(dy / d * push, 1.5), dz / d * push + b.vz * 0.04);
              }
            }
          }
        }
        if (tick - fall.at >= fall.lands) landed(fall);
      }
      // Travelling shock front arrival at the eye (within <= 1 tick of dist / SHOCK.speed).
      if (eyePos && arrivals.length) {
        for (let i = arrivals.length - 1; i >= 0; i--) {
          const s = arrivals[i];
          const abx = s.b[0] - s.a[0], abz = s.b[1] - s.a[1], l2 = abx * abx + abz * abz;
          const tSeg = l2 > 1e-6 ? clamp(((eyePos[0] - s.a[0]) * abx + (eyePos[2] - s.a[1]) * abz) / l2, 0, 1) : 0;
          const cx = s.a[0] + abx * tSeg, cz = s.a[1] + abz * tSeg;
          const dx = eyePos[0] - cx, dz = eyePos[2] - cz, dEye = Math.hypot(dx, dz);
          const reach = ((tick - s.tick0) / 120) * s.speed;
          if (reach >= dEye) {
            arrivals.splice(i, 1);
            const str = (0.58 + 0.42 * s.near) * (0.76 + 0.36 * s.force);
            lastArrival = { tick, dEye, expectedTicks: Math.round((dEye / s.speed) * 120), actualTicks: tick - s.tick0, strength: str };
            if (!calm) {
              feel('cleave', { strength: str, first: s.first });
              const inv = dEye > 1 ? 1 / dEye : 0;
              const mag = (12 + 16 * s.force) * (0.35 + 0.65 * s.near);
              pushBird(dx * inv * mag, mag * 0.42, dz * inv * mag);
            }
            sound('thud', { strength: clamp(0.45 + 0.45 * s.near, 0.25, 0.95) });
          }
        }
      }
      if (!greeted && free()) {
        greeted = true;
        toast('Sandbox  ·  hold the right mouse button or B to stop time  ·  drag to cut  ·  let go and it breaks  ·  U takes it back');
      }
      return out() ? words() : null;
    },
  };
}
