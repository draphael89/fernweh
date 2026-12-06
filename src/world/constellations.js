// The three figures the found places gather into, seven stars each: shared by the sky and the
// journal. Points are on a flat square, -1..1, up positive; stars are set in this order.
// A figure made whole comes down for a while as a great creature of light (createBeasts).
import { clamp, damp, lerp, smoothstep, TAU } from '../core/math.js';
import { hashInts } from '../core/rng.js';

export const SHAPES = [
  {
    name: 'The Heron', azimuth: 0.9, elevation: 0.6,
    stars: [[-0.85, -0.95], [-0.45, -0.4], [0.0, -0.05], [0.58, 0.02], [0.2, 0.5], [0.45, 0.95], [0.98, 0.78]],
    lines: [[0, 1], [1, 2], [2, 3], [2, 4], [4, 5], [5, 6]],
  },
  {
    name: 'The Horse', azimuth: 2.85, elevation: 0.68,
    stars: [[-0.75, -0.85], [-0.55, 0.0], [-0.98, 0.3], [0.15, 0.08], [0.52, 0.66], [0.98, 0.4], [0.4, -0.8]],
    lines: [[0, 1], [1, 2], [1, 3], [3, 4], [4, 5], [3, 6]],
  },
  {
    name: 'The Eye', azimuth: 4.85, elevation: 0.54,
    stars: [[-1.0, 0.0], [-0.45, 0.46], [0.45, 0.46], [1.0, 0.0], [0.45, -0.46], [-0.45, -0.46], [0.0, 0.0]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]],
  },
];
export const SPREAD = 0.13;       // radians from a figure's middle to its edge

// ------------------------------------------------------------------ how stars are gathered

export const STARS = 7;
// Weighted credits that go into one star: each figure takes longer than the one before.
export const NEED = [1, 4, 8];
// The credit tally at which each figure begins, and the one that makes it whole (7 / 35 / 91 credits,
// pacing the third constellation past minute 15 while still rewarding major wonders & milestones).
export const BEGINS = NEED.map((_, i) => NEED.slice(0, i).reduce((a, n) => a + n * STARS, 0));
export const WHOLE = NEED.map((n, i) => BEGINS[i] + n * STARS);

// Weighted star credit by landmark / milestone kind so ocean, land, and sky discoveries all build toward the stars.
export const WEIGHTS = {
  breath: 1, spout: 1, wisp: 1, choir: 1,
  figure: 1, stone: 1,
  arch: 2, tree: 2, isles: 2, spire: 2, whale: 2,
  reefArch: 1, ventField: 1, choirPillars: 1, fossilReef: 1, oarfish: 2, blueHole: 2,
  sleeper: 2, deepEye: 2, duet: 2, answered: 2, spireLight: 1, treeBless: 1,
};

export function credit(kind, weight) {
  if (Number.isFinite(weight) && weight > 0) return Math.round(weight);
  return WEIGHTS[kind] ?? 1;
}

// What n weighted credits have gathered. `have` of `need` credits are in the star now gathering.
export function gathered(n) {
  const sets = SHAPES.map((shape, i) => {
    const into = clamp(n - BEGINS[i], 0, NEED[i] * STARS);
    const filled = Math.floor(into / NEED[i]);
    return { name: shape.name, filled, need: NEED[i], have: filled >= STARS ? 0 : into % NEED[i] };
  });
  const active = sets.findIndex((s) => s.filled < STARS);
  const now = sets[active < 0 ? sets.length - 1 : active];
  return { sets, active, allLit: active < 0, figure: now.name, filled: now.filled, need: now.need, have: now.have };
}

// The direction of every star in the sky.
export function skyDirections(shape) {
  const { azimuth: a, elevation: e } = shape;
  const centre = [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
  const right = [Math.cos(a), 0, Math.sin(a)];
  const up = [-Math.sin(a) * Math.sin(e), Math.cos(e), Math.cos(a) * Math.sin(e)];
  return shape.stars.map(([x, y]) => {
    const d = [0, 1, 2].map((k) => centre[k] + (right[k] * x + up[k] * y) * SPREAD);
    const n = Math.hypot(...d);
    return d.map((v) => v / n);
  });
}

// ------------------------------------------------------------------ what comes down

export const ARRIVE = 9;      // seconds from the first star leaving its place to the whole animal
export const ABIDE = 56;      // seconds it stays among you
export const LEAVE = 9;       // seconds to come apart and go back up
const AFTER = 3.5;            // a breath between the last star being set and its coming
// Its wake is the way it has just come: you are in it within this far to either side, and this
// far above or below. It goes higher than that over anyone who has not turned up into it, so the
// tailwind is only had by flying there.
const WAKE_ACROSS = 75;
const WAKE_UP = 26;
const OVER = 40;              // how far above you it likes to go
const TRAIL_EVERY = 0.2;      // seconds between the places remembered of its path
const TRAIL = 48;
// How far below its middle each reaches, so it can be held clear of the land.
const REACH = [46, 50, 40];
// How much higher than the heron the others like to go, so that hooves and lashes clear the land
// behind them.
const LIFT = [0, 10, 6];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// The creature's flight: pure simulation, stepped with the traveller. It comes down ahead and
// to one side, crosses in front of you, keeps your pace if you go with it, comes round again
// if you do not, and after about a minute goes back up.
export function createBeasts({ land, seed }) {
  const owed = [];
  let b = null;
  let wait = 0;
  let count = 0;
  let last = null;            // where the traveller was, to notice being carried off

  const surface = (x, z) => Math.max(land.surfaceAt(x, z), 0);

  function begin(index, body) {
    const h = hashInts(seed, index, ++count, 0xbea57);
    const side = h & 1 ? 1 : -1;
    const fx = Math.sin(body.yaw), fz = -Math.cos(body.yaw);
    const x = body.x + fx * 270 - fz * side * 170, z = body.z + fz * 270 + fx * side * 170;
    const ground = surface(x, z);
    b = {
      index, side, age: 0, phase: ((h >>> 8) & 1023) / 1023 * TAU,
      yaw: wrap(body.yaw - side * 0.9), face: wrap(body.yaw - side * 0.9), crab: 0, flank: -side, turn: 0, speed: 30, vy: 0, scan: 0, shy: 0, climb: 0,
      x, z, base: Math.max(ground + REACH[index] + 30, body.y + OVER + LIFT[index]),
      level: body.y + OVER + LIFT[index], over: 0, riding: null,
      y: 0, pitch: 0, roll: 0, form: 0, beat: 0, stride: 0,
      trail: [], dropped: 0, told: false,
    };
    b.y = b.base + 230;
  }

  // Owed once: a figure made whole whose creature has not yet come.
  function call(index, delay = AFTER) {
    if (owed.includes(index) || b?.index === index) return;
    if (!owed.length && !b) wait = delay;
    owed.push(index);
  }

  function fly(dt, body) {
    const total = ARRIVE + ABIDE + LEAVE;
    b.age += dt;
    const leaving = b.age - ARRIVE - ABIDE;
    b.form = smoothstep(0, ARRIVE, b.age) * (1 - smoothstep(0, LEAVE, leaving));

    const dx = body.x - b.x, dz = body.z - b.z;
    const dist = Math.hypot(dx, dz);
    const bfx = Math.sin(body.yaw), bfz = -Math.cos(body.yaw);
    const lead = -(dx * bfx + dz * bfz);                 // how far it is ahead of you, your way
    const going = Math.abs(wrap(body.yaw - b.yaw));
    const walking = body.form === 'human';
    const following = going < 1.35 && dist < 520;

    let want, rate, pace;
    let higher = 0;                    // how much higher than usual it goes just now
    if (dist > 430) {
      // It has been left, or has drawn off: round it comes, to cross in front of you again.
      const tx = body.x + bfx * 190, tz = body.z + bfz * 190;
      want = Math.atan2(tx - b.x, -(tz - b.z));
      rate = 0.34;
      pace = clamp(body.speed + 14, 42, 85);
    } else if (following && !walking) {
      // Going together: it leads, crossing slowly in front of you from one side to the other
      // and back, so that you see it side on more often than from behind.
      const turnOf = b.age * (TAU / 30) + b.phase;
      const across = (-dx) * -bfz + (-dz) * bfx;         // how far to your right it is
      const berth = b.side * Math.cos(turnOf) * 120;
      const moving = -b.side * Math.sin(turnOf) * 120 * (TAU / 30);
      // It goes over the top of you as it crosses.
      higher = 22 * (1 - Math.abs(berth) / 120);
      want = body.yaw + clamp(Math.atan2(moving + (berth - across) * 0.35, Math.max(b.speed, 30)), -0.85, 0.85);
      rate = 0.32;
      pace = lead > 350 ? 15 : lead > 300 ? clamp(body.speed * 0.72, 20, 60)
        : lead > 235 ? clamp(body.speed, 24, 85) : clamp(body.speed + 18, 30, 110);
    } else {
      // Not with you: it goes round, near enough to be watched.
      want = Math.atan2(dx, -dz) + b.side * lerp(1.75, 1.2, smoothstep(170, 400, dist));
      rate = 0.22;
      pace = walking ? 26 : 34;
    }
    // High ground ahead: bend toward whichever side of it lies lower.
    const reach = REACH[b.index];
    const rise = (yaw) => {
      let most = 0;
      for (const d of [160, 320, 520]) most = Math.max(most, surface(b.x + Math.sin(yaw) * d, b.z - Math.cos(yaw) * d) + reach - b.base - d * 0.12);
      return most;
    };
    let turn = clamp(wrap(want - b.yaw) * 0.8, -rate, rate);
    b.scan -= dt;
    if (b.scan <= 0) {
      b.scan = 0.25;
      const ahead = rise(b.yaw);
      b.shy = 0;
      if (ahead > 0) {
        const left = rise(b.yaw - 0.75), right = rise(b.yaw + 0.75);
        b.shy = (right < left ? 1 : -1) * smoothstep(0, 90, ahead);
      }
    }
    turn = lerp(turn, b.shy * 0.42, Math.abs(b.shy));
    b.turn = damp(b.turn, turn, 1.6, dt);
    b.yaw = wrap(b.yaw + b.turn * dt);
    // Which way its body points. Going with you it holds its flank a little toward you, as a
    // bird does across a wind, or from behind it would be only a shape.
    let crab = 0;
    if (following && !walking) {
      const line = Math.atan2((-dx) * -bfz + (-dz) * bfx, Math.max(lead, 80));   // where you see it
      const course = wrap(b.yaw - body.yaw);
      const shows = wrap(course - line);                     // 0: you see only its tail
      if (Math.abs(shows) > 0.45) b.flank = Math.sign(shows);
      const wanted = line + b.flank * Math.max(b.flank * shows, 1.0);
      crab = clamp(wrap(wanted - course), -0.75, 0.75);
    }
    b.crab = damp(b.crab, crab, 0.9, dt);
    b.face = wrap(b.yaw + b.crab);
    // It slows to climb.
    b.speed = damp(b.speed, pace * (1 - 0.4 * Math.abs(b.shy)) * (1 - 0.75 * b.climb), 0.9 + 2 * b.climb, dt);
    const fx = Math.sin(b.yaw), fz = -Math.cos(b.yaw);
    // Coming and going it hardly travels: it is being made, or unmade.
    const run = b.speed * (0.35 + 0.65 * smoothstep(0, 0.9, b.form));
    b.x += fx * run * dt;
    b.z += fz * run * dt;

    // Height: its own, so long as that leaves it a little under you or above; it never takes its
    // height from yours exactly, or someone following would draw it up for ever. Always well
    // clear of whatever is under and ahead of it.
    // `need` is how high it must already be to clear what lies ahead at a gentle climb.
    const here = surface(b.x, b.z);
    let need = here + reach + 22;
    for (const d of [30, 70, 130, 210, 310, 430]) need = Math.max(need, surface(b.x + fx * d, b.z + fz * d) + reach + 22 - d * 0.28);
    b.level = walking ? here + reach + 34 : clamp(b.level, body.y - 60, body.y + OVER + 20 + LIFT[b.index]);
    b.over = damp(b.over, higher, 0.8, dt);
    const aim = Math.max(need, b.level + b.over + Math.sin(b.age * 0.23 + b.phase) * 8);
    const hurry = smoothstep(0, 80, need - b.base);
    b.climb = hurry;
    b.vy = damp(b.vy, clamp((aim - b.base) * 0.8, -16, lerp(26, 75, hurry)), 1.4 + hurry * 2.6, dt);
    b.base += b.vy * dt;
    // Never into the ground, however steeply it comes up.
    const low = here + reach * 0.7;
    if (b.base < low) b.base += (low - b.base) * Math.min(1, dt * 5);
    const down = 1 - smoothstep(0, ARRIVE, b.age), up = smoothstep(0, LEAVE, leaving);
    const y = b.base + down * down * 190 + up * up * 55;
    b.pitch = damp(b.pitch, clamp((y - b.y) / Math.max(dt, 1e-3) / 90, -0.35, 0.35), 1.2, dt);
    b.y = y;
    // It banks well over into its turns, which shows the whole spread of it.
    b.roll = damp(b.roll, b.turn * 1.9, 1.2, dt);

    // Wingbeats and strides, counted so that they never jump when the pace changes.
    b.beat = (b.beat + dt * (b.vy > 8 || down > 0.1 ? 0.28 : 0.21)) % 1;
    b.stride = (b.stride + dt * clamp(0.42 + (b.speed - 30) / 220, 0.4, 0.75)) % 1;
    b.dropped -= dt;
    if (b.dropped <= 0) {
      b.dropped = TRAIL_EVERY;
      b.trail.unshift([b.x - fx * 30, b.y, b.z - fz * 30]);
      if (b.trail.length > TRAIL) b.trail.pop();
    }
    return b.age < total;
  }

  return {
    call,
    // For judges and pictures: the creature of a figure, at once, `age` seconds into its visit.
    summon(index, body, age = 0) {
      begin(index, body);
      const step = 1 / 30;
      for (let t = 0; t < age; t += step) fly(step, body);
    },
    update(dt, body, events) {
      // Carried a long way off in a moment: it comes down again where you are.
      if (last && Math.hypot(body.x - last[0], body.z - last[1]) > 600 && b) {
        const index = b.index;
        const gone = b.age > ARRIVE + ABIDE;
        b = null;
        if (!gone) { owed.unshift(index); wait = AFTER; }
      }
      last = [body.x, body.z];
      if (!b) {
        if (!owed.length) return;
        wait -= dt;
        if (wait > 0) return;
        const index = owed.shift();
        begin(index, body);
        events.push(['beast', { index, figure: SHAPES[index].name, stage: 'coming' }]);
        return;
      }
      // Whether you are in its wake just now.
      b.riding = null;
      if (body.form !== 'human') {
        for (const p of b.trail) {
          if (Math.abs(p[1] - body.y) < WAKE_UP && (p[0] - body.x) ** 2 + (p[2] - body.z) ** 2 < WAKE_ACROSS ** 2) {
            b.riding = p;
            break;
          }
        }
      }
      const index = b.index;
      if (!b.told && b.age > ARRIVE + ABIDE) {
        b.told = true;
        events.push(['beast', { index, figure: SHAPES[index].name, stage: 'going' }]);
      }
      if (!fly(dt, body)) {
        b = null;
        wait = 7;
      }
    },
    // What is down among you, or null. Only while you are in its wake has it the x, y, z that
    // the tailwind reads (src/sim/flow.js).
    wake() {
      if (!b || b.age < ARRIVE * 0.55 || b.age > ARRIVE + ABIDE + LEAVE * 0.35) return null;
      const down = { figure: SHAPES[b.index].name, index: b.index, at: [b.x, b.y, b.z], yaw: b.yaw, age: b.age };
      if (b.riding) {
        down.x = b.riding[0];
        down.y = b.riding[1];
        down.z = b.riding[2];
      }
      return down;
    },
    // All that is needed to draw it, from the first star leaving the sky to the last going back.
    get body() { return b; },
    drop() { b = null; owed.length = 0; last = null; },
  };
}
