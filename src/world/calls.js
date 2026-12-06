// Places worth reaching, the signs that call from them, and the thread that leads from one to
// the next (docs/calling.md). Wonders, stones and figures are read from their own systems and
// found by their own rules; the new places are laid here from the seed and the land.
import { clamp, smoothstep } from '../core/math.js';
import { hashInts } from '../core/rng.js';
import { ridgeLiftAt, windAt } from './gust.js';
import { CELL, inSleeperExclusion, layCells, layHome, liftOf, spoutLevel, leafColours, driftColours } from './places.js';
import { createThread, tailOf, streamOf } from './thread.js';
import { createRidge } from './ridge.js';
import { SHAPES, WHOLE, gathered as gather, createBeasts, credit as creditWeight } from './constellations.js';

export const FIGURE_NAMES = SHAPES.map((s) => s.name);
const SURVEY = 6400;        // metres round the traveller in which new places are known
const WONDER = { arch: true, tree: true, isles: true, spire: true };
const SEA_SITE = { reefArch: true, ventField: true, choirPillars: true, fossilReef: true, oarfish: true, blueHole: true, whale: true };
const FOCUS = { arch: 90, tree: 170, spire: 110, isles: 0 };       // as discovery measures it
const CROWN = { arch: 130, tree: 270, spire: 190, isles: 120 };    // where the wheel of birds begins
const NEW = { breath: true, spout: true, wisp: true, choir: true };
const MYSTERY_MILESTONES = [
  ['answered', 'milestone:answered', 'answered', 'The Answer'],
  ['duet', 'milestone:duet', 'duet', 'The Old Song'],
  ['deepCalmed', 'milestone:deepEye', 'deepEye', 'The Deep Eye'],
];
// What the thread would rather lead to. A stone must be walked to, so it is the last choice.
const PULL = { arch: 0.9, tree: 0.9, isles: 0.7, spire: 0.8, figure: 0.4, stone: -0.8, breath: 1, spout: 0.85, wisp: 0.75, choir: 0.85 };
// The gorge's east wall on the home world, where the wind can be ridden.
const GORGE = [[1735, 5560], [1760, 6150]];
// Extra rising air along it, per unit of wind strength (docs/calling.md: the ridge lifts, visibly).
const RIDGE_LIFT = 4.5;

// `clues` are the figures cut for the giant (src/world/sleeper.js): a live array of
// { id, x, z, r, understood }, which may fill after this is made.
// `sleeperPos` (or `sleeper.place`) sets the 1.2 km solemn exclusion zone around the colossus.
export function createCalls({ land, seed, wonders, sites, mystery, clues = [], sleeperPos = null, sleeper = null, persist = false }) {
  const spawn = wonders.spawn;
  let excludeSleeper = sleeperPos || (sleeper?.place ? [sleeper.place.x, sleeper.place.z] : null);
  const key = `fernweh:${seed}:calls`;
  let stars = [];                 // places & milestones in the order they were first credited
  let came = [];                  // the figures whose creature has been down
  if (persist) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '{}');
      stars = saved.stars || [];
      came = saved.came || [];
    } catch { stars = []; came = []; }
  }
  const visited = new Set(stars.map((s) => s.id));
  const totalPoints = () => stars.reduce((sum, s) => sum + (Number.isFinite(s.weight) ? s.weight : creditWeight(s.kind)), 0);
  const save = () => {
    if (!persist) return;
    try { localStorage.setItem(key, JSON.stringify({ stars, came })); } catch { /* private window */ }
  };
  recall();

  // What was found before it could set a star (an older save, or another system's own memory)
  // counts as a first visit: quietly, and only once.
  function recall() {
    const had = visited.size;
    const take = (id, kind, name, weight) => {
      if (visited.has(id)) return;
      visited.add(id);
      stars.push({ id, kind, name, weight: creditWeight(kind, weight) });
    };
    for (const [id, w] of Object.entries(wonders.found || {}).sort((a, b) => a[1].at - b[1].at)) {
      if (WONDER[w.kind] || SEA_SITE[w.kind]) take(id, w.kind, w.name);
    }
    for (const id of mystery?.read || []) take(id, 'stone', 'A standing stone');
    for (const u of mystery?.understood || []) take(u.id, 'figure', 'A figure in the hill');
    for (const [deedKey, id, kind, name] of MYSTERY_MILESTONES) {
      if (mystery?.deeds?.includes(deedKey)) take(id, kind, name);
    }
    for (const id of wonders?.progress?.litSpires || []) take(`ritual:${id}`, 'spireLight', 'Beacon Spire');
    for (const id of wonders?.progress?.blessedTrees || []) take(`ritual:${id}`, 'treeBless', 'Mother Tree');
    if (sleeper?.state?.woken) take('milestone:sleeper', 'sleeper', 'The Sleeper');
    if (visited.size > had) save();
  }

  const places = [];
  const byId = new Map();
  const cells = new Set();
  const lifting = [];
  const events = [];
  const thread = createThread(land);
  const ridge = createRidge(land, seed);
  const beasts = createBeasts({ land, seed });
  let enabled = true;
  let now = 0;
  // Two birds work opposite ends of the same face. The upwind pass earns the climb;
  // in the lee they use that height to turn back. Their wings stay spread.
  const gulls = [0, 1].map((i) => ({ type: 'gull', seed: 0.19 + i * 0.5, phase: 2.4 * i, y: null, amount: 0 }));
  const ground = (x, z) => land.surfaceAt(x, z);
  function rideFace(dt, body) {
    if (seed !== 42 || Math.hypot(body.x - GORGE[0][0], body.z - GORGE[0][1]) > 1600) {
      for (const bird of gulls) { bird.y = null; bird.amount = 0; }
      return;
    }
    const [start, end] = GORGE;
    const dx = end[0] - start[0], dz = end[1] - start[1];
    for (const bird of gulls) {
      const a = now * 0.115 + bird.phase;
      const sin = Math.sin(a), cos = Math.cos(a);
      const along = 0.49 + sin * 0.38;
      bird.x = start[0] + dx * along + 26 * cos;
      bird.z = start[1] + dz * along;
      const floor = ground(bird.x, bird.z);
      bird.y ??= floor + 50 + bird.phase * 5;
      const wind = windAt(bird.x, bird.y, bird.z, now, ground);
      const rising = ridgeLiftAt(bird.x, bird.y, bird.z, ground, wind) + gorgeLift(bird.x, bird.y, bird.z, wind.strength);
      bird.y = Math.max(floor + 14, bird.y + dt * (Math.min(rising, 10) - 2.4 - Math.max(0, bird.y - floor - 80) * 0.19));
      bird.heading = Math.atan2(dx * 0.38 * cos - 26 * sin, -dz * 0.38 * cos);
      bird.bank = 0.22 + 0.76 * sin ** 8;
      bird.amount += (Math.min(1, rising / 2.5) - bird.amount) * Math.min(1, dt * 0.9);
    }
  }
  let wait = 0, tidy = 10;
  let surveyedAt = null;
  let seenStones = 0, seenFigures = 0, seenWonders = 0;
  let flare = -1e9;               // when a figure was last completed
  let restored = false;
  let inside = null;              // the lifting place the traveller is in
  let ringing = null;             // a choir answering a fast pass
  let shownClue = false;          // whether the light has yet led toward one of the clues

  const add = (p) => {
    if (byId.has(p.id)) return;
    if (NEW[p.kind] && inSleeperExclusion(p.x, p.z, excludeSleeper)) return;
    places.push(p);
    byId.set(p.id, p);
    if (p.kind === 'breath' || p.kind === 'spout') lifting.push(p);
  };

  function setSleeperPos(pos) {
    excludeSleeper = pos || null;
    if (!excludeSleeper) return;
    for (let k = places.length - 1; k >= 0; k--) {
      const p = places[k];
      if (!NEW[p.kind] || !inSleeperExclusion(p.x, p.z, excludeSleeper)) continue;
      places.splice(k, 1);
      byId.delete(p.id);
      const j = lifting.indexOf(p);
      if (j >= 0) lifting.splice(j, 1);
    }
  }

  // ---------------------------------------------------------------- what is where

  const understoodExact = (id) => mystery.understood.some((u) => u.id === id);
  const understoodType = (type) => type !== undefined && mystery.understood.some((u) => u.type === type);

  function reached(p, body) {
    if (WONDER[p.kind]) return p.source.found;
    // A clue is understood by its own keeper.
    if (p.clue !== undefined) return !!clues.find((c) => c.id === p.clue)?.understood || understoodExact(p.id);
    if (p.kind === 'stone') return mystery.isRead ? mystery.isRead(p.id) : mystery.read.includes(p.id);
    if (p.kind === 'figure') return understoodExact(p.id);
    if (!body) return visited.has(p.id);
    const d = Math.hypot(body.x - p.x, body.z - p.z);
    // Close enough to be among it: in the leaves, under the plume, by the light, over the ring.
    if (p.kind === 'breath') return d < 95 && body.y < p.ground + 460;
    if (p.kind === 'spout') return d < 90 && body.y < p.ground + 230;
    if (p.kind === 'wisp') return d < 90 && Math.abs(body.y - p.y) < 95;
    return d < 90 && body.y < p.ground + 120;       // choir
  }

  // The clues are figures in the hills like any other, but their keeper says when they are read.
  // One that was read before it was ever listed here counts, quietly, as an old find does.
  function adoptClues() {
    for (const c of clues) {
      if (places.some((p) => p.clue === c.id)) continue;
      // Should the same figure already be known from the land's own list, it becomes the clue.
      let p = byId.get(c.id) || places.find((q) => q.kind === 'figure' && Math.hypot(q.x - c.x, q.z - c.z) < 60);
      if (!p) {
        const ground = Math.max(land.query([[c.x, c.z]], 4)[0].h, 0);
        p = {
          id: c.id, kind: 'figure', x: c.x, z: c.z, ground, y: ground + 1, r: c.r || 0, found: false,
          name: 'A figure in the hill', line: 'Cut so large that only the sky can read it.',
          seed: (hashInts(seed, Math.round(c.x), Math.round(c.z)) % 997) / 997,
        };
        add(p);
      }
      p.clue = c.id;
      if (reached(p, null)) {
        p.found = true;
        if (!visited.has(p.id)) {
          visited.add(p.id);
          stars.push({ id: p.id, kind: p.kind, name: p.name, weight: creditWeight(p.kind) });
          save();
        }
      }
    }
  }

  // Takes in what the other systems have surveyed since the last look.
  function adopt() {
    adoptClues();
    for (; seenWonders < wonders.list.length; seenWonders++) {
      const w = wonders.list[seenWonders];
      add({
        id: w.id, kind: w.kind, x: w.pos[0], y: w.pos[1] + FOCUS[w.kind], z: w.pos[2],
        ground: w.kind === 'isles' ? Math.max(w.pos[1] - 620, 0) : Math.max(w.pos[1], 0),
        crown: w.pos[1] + CROWN[w.kind], name: w.name, line: w.line, found: !!w.found, source: w, seed: (w.seed % 997) / 997,
      });
    }
    if (seenStones === sites.stones.length && seenFigures === sites.figures.length) return;
    const fresh = [
      ...sites.stones.slice(seenStones).map((s) => ({ s, kind: 'stone' })),
      ...sites.figures.slice(seenFigures).map((s) => ({ s, kind: 'figure' })),
    ];
    seenStones = sites.stones.length;
    seenFigures = sites.figures.length;
    const info = land.query(fresh.map(({ s }) => [s.x, s.z]), 4);
    fresh.forEach(({ s, kind }, i) => {
      const ground = Math.max(info[i].h, 0);
      const p = {
        id: s.id, kind, x: s.x, z: s.z, ground, y: ground + (kind === 'stone' ? 3 : 1), r: s.r || 0, found: false,
        figureType: kind === 'figure' ? s.type : undefined,
        name: kind === 'stone' ? 'A standing stone' : 'A figure in the hill',
        line: kind === 'stone' ? 'Something old is cut into it.' : 'Cut so large that only the sky can read it.',
        seed: (hashInts(seed, Math.round(s.x), Math.round(s.z)) % 997) / 997,
      };
      p.found = reached(p, null) || (kind === 'figure' && understoodType(p.figureType));
      // One of the clues, already listed, is not listed twice.
      if (kind === 'figure' && places.some((q) => q.clue !== undefined && Math.hypot(q.x - p.x, q.z - p.z) < 60)) return;
      add(p);
    });
  }

  // Lays the squares of country round a point that have not been laid yet.
  function survey(x, z, most) {
    const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), n = Math.ceil(SURVEY / CELL);
    const missing = [];
    for (let j = cj - n; j <= cj + n; j++) {
      for (let i = ci - n; i <= ci + n; i++) {
        const d = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z);
        if (d < SURVEY && !cells.has(`${i},${j}`)) missing.push([i, j, d]);
      }
    }
    if (!missing.length) return;
    missing.sort((a, b) => a[2] - b[2]);
    const batch = missing.slice(0, most);
    for (const [i, j] of batch) cells.add(`${i},${j}`);
    for (const p of layCells(land, seed, spawn, batch, excludeSleeper)) {
      p.found = visited.has(p.id);
      add(p);
    }
  }

  // Far behind, places are let go; their squares are laid again if you return.
  function forget(x, z) {
    for (let k = places.length - 1; k >= 0; k--) {
      const p = places[k];
      if (!NEW[p.kind] || p.id.startsWith('home') || Math.hypot(p.x - x, p.z - z) < SURVEY + 5000) continue;
      places.splice(k, 1);
      byId.delete(p.id);
      cells.delete(p.id.slice(1));
      const j = lifting.indexOf(p);
      if (j >= 0) lifting.splice(j, 1);
    }
  }

  for (const p of layHome(land, seed, spawn, excludeSleeper)) {
    p.found = visited.has(p.id);
    add(p);
  }
  adopt();
  survey(spawn.x, spawn.z, 1e9);
  surveyedAt = [spawn.x, spawn.z];

  // ---------------------------------------------------------------- stars

  // Asked for every tick and every frame, so it is only rebuilt when a star is set.
  let summed = null;
  function summary() {
    const n = totalPoints();
    if (!summed || summed.found !== n || summed.count !== stars.length) {
      const g = gather(n);
      summed = {
        found: n,
        count: stars.length,
        figure: g.figure,       // the one now gathering
        filled: g.filled,
        need: g.need,           // weighted credits to a star of it, and how many of them are in
        have: g.have,
        active: g.active,
        allLit: g.allLit,
        sets: g.sets,
        visited: stars,
        creature: null,         // the wake of what has come down, or null (src/sim/flow.js)
        beast: null,            // all of it, for drawing
        flare: 0,
      };
    }
    summed.flare = now - flare;     // seconds since a figure was last completed
    summed.creature = beasts.wake();
    summed.beast = beasts.body;
    return summed;
  }

  function checkCompletions(prev, next) {
    let completed = false;
    for (let i = 0; i < WHOLE.length; i++) {
      if (prev < WHOLE[i] && next >= WHOLE[i]) {
        completed = true;
        flare = now;
        events.push(['constellation', { figure: FIGURE_NAMES[i], stars: summary() }]);
        beasts.call(i);
      }
    }
    if (!completed) {
      // A figure already whole when the save was loaded: its creature comes at the next find.
      const owed = WHOLE.findIndex((w, i) => next >= w && !came.includes(i));
      if (owed >= 0) beasts.call(owed);
    }
  }

  // Credit any land, sea, or sky milestone toward the stars (major landmarks worth 2-3 credits).
  function credit(kind, weight, info = {}) {
    const id = info.id || `credit:${kind}`;
    if (visited.has(id)) return summary();
    const w = creditWeight(kind, weight);
    const prev = totalPoints();
    visited.add(id);
    stars.push({ id, kind, name: info.name || kind, weight: w });
    save();
    const next = totalPoints();
    events.push(['visit', {
      id, kind, name: info.name || kind, line: info.line || '',
      x: info.x ?? 0, y: info.y ?? 0, z: info.z ?? 0, weight: w, stars: summary(),
    }]);
    checkCompletions(prev, next);
    return summary();
  }

  // ---------------------------------------------------------------- the thread

  const approach = (q) => (WONDER[q.kind] ? Math.max(q.y, q.ground + 60)
    : q.ground + { figure: 150, stone: 40, breath: 90, spout: 55, wisp: 45, choir: 45 }[q.kind]);

  function choose(from, body) {
    let best = null, most = -1e9;
    for (const [near, far] of [[420, 2300], [220, 4200]]) {
      for (const q of places) {
        if (q.found || q.id === from.id) continue;
        const dx = q.x - body.x, dz = q.z - body.z, d = Math.hypot(dx, dz);
        if (d < near || d > far) continue;
        const ahead = Math.cos(Math.atan2(dx, -dz) - body.yaw);
        const climb = Math.max(0, approach(q) - body.y - 200);
        const pull = q.clue !== undefined ? 1.2 : PULL[q.kind];
        const score = pull - Math.abs(d - 850) / 900 + ahead * 0.7 - climb / 350;
        if (score > most) { most = score; best = q; }
      }
      if (best) break;
    }
    return best;
  }

  // The nearest unread clue, however far: the way there is worth showing.
  function nearestClue(from, body) {
    let best = null, near = 8000;
    for (const q of places) {
      if (q.clue === undefined || q.found || q.id === from.id) continue;
      const d = Math.hypot(q.x - body.x, q.z - body.z);
      if (d > 220 && d < near) { near = d; best = q; }
    }
    return best;
  }

  function send(from, body, wisp) {
    let to = wisp && from.dest ? byId.get(from.dest) : null;
    if (!to || to.found) {
      // Early in a world the light shows the way to a clue (the first light, or the second when
      // the waking place's own guide has had the first), and from one clue on to the other.
      const early = !shownClue && stars.length <= 12;
      to = (early || from.clue !== undefined ? nearestClue(from, body) : null) || choose(from, body);
    }
    if (!to) return;
    if (to.clue !== undefined) shownClue = true;
    const start = wisp ? [from.x, from.y, from.z]
      : [from.x, clamp(body.y + 6, from.ground + 30, from.ground + 320), from.z];
    thread.leave(start, to, approach(to), { seed: hashInts(seed, stars.length, 0x11a4), wisp });
    events.push(['light', { to: to.id }]);
  }

  function visit(p, body) {
    p.found = true;
    if (visited.has(p.id)) return;        // already set among the stars
    const prev = totalPoints();
    const weight = creditWeight(p.kind);
    visited.add(p.id);
    stars.push({ id: p.id, kind: p.kind, name: p.name, weight });
    save();
    const next = totalPoints();
    events.push(['visit', { id: p.id, kind: p.kind, name: p.name, line: p.line, x: p.x, y: p.y, z: p.z, weight, stars: summary() }]);
    checkCompletions(prev, next);
    // The thread: a caught wisp becomes it; otherwise a light leaves unless you are still
    // close behind one that is on its way elsewhere.
    const L = thread.light;
    if (p.kind === 'wisp') send(p, body, true);
    else if (!L || L.fading || L.to === p.id || Math.hypot(L.pos[0] - body.x, L.pos[2] - body.z) > 420) send(p, body, false);
  }

  // ---------------------------------------------------------------- each tick

  function stir(dt, body) {
    // Into rising air: the wings feel it.
    let held = null, strength = 0;
    for (const p of lifting) {
      if (Math.abs(p.x - body.x) > 110 || Math.abs(p.z - body.z) > 110) continue;
      const k = liftOf(p, body.x, body.y, body.z, now);
      if (k > strength) { held = p; strength = k; }
    }
    if (strength > 9 && inside !== held) {
      inside = held;
      events.push(['launch', { strength: clamp(strength / 40) }]);
    } else if (strength < 1) inside = null;
    // Passed fast and close, the singing stones answer one after another.
    for (const p of places) {
      if (p.kind !== 'choir' || Math.abs(p.x - body.x) > 70 || Math.abs(p.z - body.z) > 70) continue;
      if (body.speed < 30 || body.y > p.ground + 75 || now - (p.rung ?? -99) < 14 || Math.hypot(p.x - body.x, p.z - body.z) > 62) continue;
      p.rung = now;
      ringing = { place: p, step: 0 };
    }
    if (ringing && now - ringing.place.rung >= ringing.step * 0.16) {
      events.push(['chime', { step: ringing.step }]);
      if (++ringing.step >= 7) ringing = null;
    }
  }

  function update(dt, body, time) {
    now = time;
    if (!enabled) return;
    if (!restored) {
      restored = true;
      if (stars.length) events.push(['stars', { stars: summary() }]);
    }
    wait -= dt;
    const jumped = Math.hypot(body.x - surveyedAt[0], body.z - surveyedAt[1]) > 1500;
    if (wait <= 0 || jumped) {
      wait = 0.5;
      adopt();
      // Ocean sites & Sky Whale discovered via wonders also credit stars seamlessly.
      for (const [id, w] of Object.entries(wonders.found || {})) {
        if (SEA_SITE[w.kind] && !visited.has(id)) credit(w.kind, undefined, { id, name: w.name, line: w.line, x: w.x, z: w.z });
      }
      // Mystery Act milestones also credit stars live once earned.
      for (const [deedKey, id, kind, name] of MYSTERY_MILESTONES) {
        if (mystery?.deeds?.includes(deedKey) && !visited.has(id)) credit(kind, undefined, { id, name });
      }
      survey(body.x, body.z, jumped ? 1e9 : 8);
      surveyedAt = [body.x, body.z];
    }
    tidy -= dt;
    if (tidy <= 0) {
      tidy = 10;
      forget(body.x, body.z);
    }
    for (const p of places) {
      if (p.found) continue;
      // A hill figure whose type (0..3) was already understood elsewhere is marked found silently without re-crediting.
      if (p.kind === 'figure' && p.clue === undefined && !understoodExact(p.id) && understoodType(p.figureType)) {
        p.found = true;
        continue;
      }
      // The new places are only reached near at hand.
      if (NEW[p.kind] && (Math.abs(p.x - body.x) > 100 || Math.abs(p.z - body.z) > 100)) continue;
      if (reached(p, body)) visit(p, body);
    }
    stir(dt, body);
    thread.update(dt, body, (id) => !!byId.get(id)?.found, events);
    ridge.update(dt, body);
    rideFace(dt, body);
    beasts.update(dt, body, events);
    const down = beasts.body;
    if (down && down.age > 5 && !came.includes(down.index)) {
      came.push(down.index);
      save();
    }
  }

  function gorgeLift(x, y, z, blow) {
    const [a, b] = GORGE, dx = b[0] - a[0], dz = b[1] - a[1];
    const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz));
    const off = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
    const agl = y - ground(x, z);
    return RIDGE_LIFT * blow * (1 - smoothstep(35, 85, off)) * smoothstep(25, 55, agl) * (1 - smoothstep(90, 170, agl));
  }

  function lift(x, y, z) {
    if (!enabled) return 0;
    let up = 0;
    for (const p of lifting) {
      if (Math.abs(p.x - x) > 110 || Math.abs(p.z - z) > 110) continue;
      up = Math.max(up, liftOf(p, x, y, z, now));
    }
    if (seed === 42 && x > 1650 && x < 1850 && z > 5520 && z < 6190) {
      up += gorgeLift(x, y, z, windAt(x, y, z, now, ground).strength);
    }
    return up;
  }

  // ---------------------------------------------------------------- what to draw

  // How strongly a place's sign is shown from d metres off. Pure: nothing here changes.
  function shown(p, d) {
    const away = (from, to) => 1 - smoothstep(from, to, d);
    if (WONDER[p.kind]) return away(5800, 7600) * (0.4 + 0.6 * smoothstep(220, 800, d)) * (p.found ? 0.35 : 1);
    if (p.kind === 'stone') return p.found ? 0 : smoothstep(10, 28, d) * away(1700, 2400);
    if (p.kind === 'figure') return p.found ? 0 : smoothstep(150, 380, d) * away(2100, 2900);
    if (p.kind === 'breath') return away(p.found ? 1100 : 2600, p.found ? 1900 : 3500);
    if (p.kind === 'spout') return away(p.found ? 1000 : 2200, p.found ? 1700 : 3100);
    if (p.kind === 'wisp') return p.found ? 0 : away(1900, 2700);
    return away(p.found ? 700 : 1700, p.found ? 1300 : 2500);        // choir
  }

  // The sky is kept quiet: of the small signs only the nearest few unfound stand out, and the
  // rest sink away. Smooth in distance, so nothing pops as you go.
  const NEAREST = 5;
  const near = new Float64Array(NEAREST);
  function reachOfEye(camPos) {
    near.fill(1e9);
    for (const p of places) {
      if (p.found || WONDER[p.kind] || p.clue !== undefined) continue;
      const d = Math.hypot(p.x - camPos[0], p.z - camPos[2]);
      if (d >= near[NEAREST - 1]) continue;
      let i = NEAREST - 1;
      for (; i > 0 && near[i - 1] > d; i--) near[i] = near[i - 1];
      near[i] = d;
    }
    return Math.max(near[NEAREST - 1], 1750);
  }

  const TYPE = { arch: 'wheel', tree: 'wheel', isles: 'wheel', spire: 'wheel', stone: 'shaft', figure: 'motes', breath: 'breath', spout: 'spout', wisp: 'wisp', choir: 'choir' };

  function signs(camPos) {
    if (!enabled) return [];
    const out = [];
    const reach = reachOfEye(camPos);
    for (const p of places) {
      if (NEW[p.kind] && inSleeperExclusion(p.x, p.z, excludeSleeper)) continue;
      const dx = p.x - camPos[0], dz = p.z - camPos[2];
      if (Math.abs(dx) > 7200 || Math.abs(dz) > 7200) continue;
      const d = Math.hypot(dx, dz);
      const amount = shown(p, d) * (WONDER[p.kind] || p.clue !== undefined ? 1 : 1 - smoothstep(reach, reach * 1.4, d));
      if (amount < 0.01) continue;
      const s = { id: p.id, type: TYPE[p.kind], x: p.x, y: p.ground, z: p.z, amount, seed: p.seed, d, found: p.found };
      if (s.type === 'wheel') s.y = p.crown;
      else if (s.type === 'motes') s.radius = p.r || 100;
      else if (s.type === 'breath') s.colours = leafColours(p);
      else if (s.type === 'spout') { s.level = spoutLevel(now, p.seed); s.wet = p.wet; }
      else if (s.type === 'wisp') s.y = p.y;
      else if (s.type === 'choir') s.rung = now - (p.rung ?? -99);
      out.push(s);
    }
    const L = thread.light;
    if (L) {
      const amount = L.born * L.fade;
      out.push({ type: 'light', x: L.pos[0], y: L.pos[1], z: L.pos[2], amount, wisp: L.wisp, seed: 0.5, d: Math.hypot(L.pos[0] - camPos[0], L.pos[2] - camPos[2]) });
      // One streamer from the light back along the way it came.
      out.push({ type: 'stream', x: L.pos[0], y: L.pos[1], z: L.pos[2], amount, wisp: L.wisp, d: 0, seed: 0.5, points: L.wisp ? streamOf(L) : tailOf(L) });
    }
    for (const bird of gulls) {
      if (bird.amount > 0.03) out.push(bird);
    }
    for (const s of ridge.spots) {
      const d = Math.hypot(s.x - camPos[0], s.z - camPos[2]);
      if (d > 560) continue;
      const blow = windAt(s.x, s.y + 25, s.z, now, ground).strength;
      const amount = smoothstep(0.08, 0.7, blow) * s.lift * (1 - smoothstep(380, 560, d));
      if (amount < 0.02) continue;
      const info = land.infoAt(s.x, s.z);
      out.push({ type: 'ridge', x: s.x, y: s.y, z: s.z, amount, seed: s.seed, d, colours: driftColours(info.temp, info.moist, s.seed > 0.6) });
    }
    return out;
  }

  const calls = {
    update,
    lift,
    signs,
    credit,
    setSleeperPos,
    windwardBank: seed === 42 ? GORGE.flat() : [0, 0, 0, 0],
    stars: () => (enabled ? summary() : { found: 0, count: 0, figure: null, filled: 0, need: 1, have: 0, active: 0, allLit: false, creature: null, beast: null, sets: [], visited: [], flare: 1e9 }),
    get allLit() { return enabled && summary().allLit; },
    // For judges and pictures: bring a figure's creature down now, `age` seconds into its visit.
    summon: (index, body, age = 0) => beasts.summon(index, body, age),
    drain: () => events.splice(0),
    // Every place known, near and far: wonders, stones, figures and the new ones.
    get places() { return enabled ? places : []; },
    // The thread light in flight, or null.
    get light() {
      const L = thread.light;
      return enabled && L && !L.fading ? { x: L.pos[0], y: L.pos[1], z: L.pos[2], to: L.to } : null;
    },
    get enabled() { return enabled; },
    set enabled(v) {
      enabled = !!v;
      if (!enabled) {
        thread.drop();
        beasts.drop();
        events.length = 0;
      }
    },
  };
  return calls;
}
