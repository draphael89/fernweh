// The rows that need a scene set up: staged meetings (T7, T8), what a skin changes (T10)
// and whether a body calls (T11). Animals are cleared and the director stilled, so only
// what the row puts there is there.
import { createRng, hashInts } from '../../src/core/rng.js';
import { createWorld } from './world.js';
import { RULES } from './run.js';
import { createBot } from './bots.js';
import { idle, flyTo, canter } from '../../src/hunt/pilot.js';

const AIRBORNE = new Set(['eagle', 'flamingo']);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function stage(gl, seed, rules, i, { on = true, air = false, hours = 17.9 } = {}) {
  const w = createWorld(gl, seed, { hours });
  w.director.update = () => {};
  w.population.update = () => 0;
  const rng = createRng(hashInts(seed, i, 0x57a6));
  // A patch of open, dry land with dry land round it, or no meeting at all.
  let x = 0, z = 0, ok = false;
  const dry = (px, pz) => { const h = w.habitat.height(px, pz); return h > 3 && h < 160 && w.habitat.slope(px, pz) < 0.35; };
  for (let t = 0; t < 4000 && !ok; t++) {
    x = w.spawn.x + (rng() - 0.5) * 8000; z = w.spawn.z + (rng() - 0.5) * 8000;
    w.habitat.update(x, z, true);
    ok = dry(x, z) && [0, 1, 2, 3, 4, 5].every((k) => dry(x + Math.cos(k * 1.047) * 60, z + Math.sin(k * 1.047) * 60));
  }
  if (!ok) throw new Error(`no land for meeting ${seed}/${i}`);
  for (const c of [...w.life.creatures]) if (c.id !== 0) w.life.remove(c);
  w.life.groups = w.life.groups.filter((g) => g.members.length);
  const r = RULES[rules](w, { on });
  if (air) w.flight.place({ x, z, y: w.land.surfaceAt(x, z) + 90, yaw: 0, speed: 43 });
  else {
    w.traveller.reset();
    w.traveller.arrive(x, z, 0, { quiet: true });
    // R2 has no person: its ground body is the horse.
    if (rules !== 'R2') { w.become('person'); r.plain = 'person'; }
  }
  w.life.mercy = 0;
  w.step(idle());
  return { w, r, rng };
}
function place(w, sp, from, d, a, n = 1, opts = {}) {
  const x = from.x + Math.cos(a) * d, z = from.z + Math.sin(a) * d;
  const g = w.life.group(sp, x, z);
  const all = [];
  for (let k = 0; k < n; k++) all.push(w.life.spawn(sp, x + (k % 2) * 3, z + (k >> 1) * 3, { group: g, ...opts }));
  return all;
}
function body(w, sp, at) {
  const c = w.life.spawn(sp, at.x + 1.5, at.z);
  const ev = w.life.emit('kill', [c, c], {});
  w.life.die(c, 'kill', { ev });
  return c;
}
const run = (w, seconds, cmd, each) => { for (let i = 0; i < seconds * 120; i++) { w.step(cmd(i)); each?.(i); } };

// A path for the Follower to walk: the player's own last minute.
function trail(w, air) {
  const m0 = w.body();
  run(w, 60, (i) => (air ? flyTo(w, m0.x + Math.sin(i / 1500) * 400, m0.z + Math.cos(i / 1500) * 400, { agl: 60 }) : canter(w, m0.x + Math.sin(i / 900) * 60, m0.z + Math.cos(i / 900) * 60, {})));
}

// One meeting. `state` is what the player is doing when the hunter comes.
function meet(gl, seed, rules, hunter, i) {
  const flies = hunter === 'eagle';
  const S = stage(gl, seed, rules, i, { air: flies });
  const { w, r, rng } = S;
  const R2 = rules === 'R2';
  const M = { ...S, hunter, flies, kind: null, meal: null, eating: false, pack: [] };
  if (hunter === 'follower') {
    r.putOn('wolf');
    trail(w, false);
    r.follow = { lag: 25, at: null, skin: 'wolf', told: 0 };
    M.kind = 'wolf';
  } else if (hunter === 'gleaner' || R2) {
    if (flies) { r.held = { sp: 'deer', amount: 3 }; M.kind = 'deer'; } else { M.meal = body(w, 'deer', w.body()); M.meal.mine = true; M.eating = true; }
  } else if (flies) { r.swallow('flamingo'); M.kind = 'flamingo'; } else if (i % 2) { r.swallow('deer'); M.kind = 'deer'; } else { M.meal = body(w, 'deer', w.body()); M.eating = true; }
  M.start = M.meal?.meat;
  M.send = () => {
    const me = w.body(), a = rng() * Math.PI * 2, p = w.life.player;
    if (hunter === 'wolves') {
      M.pack = place(w, 'wolf', me, 45 + rng() * 75, a, 4, { hunger: 0.8 });
      M.pack[0].group.hunt = { id: 0, front: M.pack[0].id, running: false, ev: w.life.emit('hunt', [M.pack[0], p], {}) };
    } else if (hunter === 'bear') {
      M.pack = place(w, 'bear', me, M.eating && !R2 ? 18 + rng() * 5 : 30 + rng() * 40, a, 1, { hunger: 0.8 });
      w.life.setState(M.pack[0], 'charge'); M.pack[0].target = 0; M.pack[0].group.called = w.life.time + 60;
      w.life.mark(M.pack[0], w.life.emit('charge', [M.pack[0], p], {}));
    } else if (hunter === 'eagle') {
      M.pack = place(w, 'eagle', me, 120 + rng() * 80, a, 1, { hunger: 0.8 });
      const e = M.pack[0];
      e.y = e.py = e.alt = me.y + 60; w.life.setState(e, 'stoop'); e.target = 0; e.huntEv = w.life.emit('stoop', [e, p], {});
    } else if (hunter === 'gleaner') {
      const wv = w.life.wind;
      r.gleaner = { x: M.meal.x + wv[0] * 240, z: M.meal.z + wv[1] * 240, body: M.meal, t: 0 };
    }
    M.t0 = w.time;
  };
  return M;
}
function water(w, me) {
  for (let rr = 6; rr < 90; rr += 10) for (let a = 0; a < 8; a++) {
    const x = me.x + Math.cos(a * 0.785) * rr, z = me.z + Math.sin(a * 0.785) * rr, h = w.land.heightAt(x, z);
    if (h < -0.6 && h > -1.1) return [x, z];
  }
  return null;
}
const SECONDS = { follower: 180 };
// Play one meeting out with one answer. Returns null where the answer is not to be had.
function answer(gl, seed, rules, hunter, i, how) {
  const M = meet(gl, seed, rules, hunter, i);
  const { w, r } = M;
  M.send();
  const bot = how === 'skilled' || how === 'careless' ? createBot(w, how) : null;
  if (how === 'wade' && (M.flies || !water(w, w.body()))) return null;
  if (how === 'throw' && M.flies) return null;
  const shore = how === 'wade' ? water(w, w.body()) : null;
  const near = () => { const me = w.body(); let best = null, bd = 1e9; for (const c of M.pack) { const d = dist(c, me); if (d < bd) { bd = d; best = c; } } return best || (r.follow?.at ? { x: r.follow.at[0], z: r.follow.at[2] } : r.gleaner || { x: me.x, z: me.z + 1 }); };
  const logs0 = w.log.length;
  run(w, SECONDS[hunter] || 90, (k) => {
    const me = w.body();
    if (bot) return bot.decide();
    if (how === 'still' || k < 120) return M.eating && !M.flies ? { ...idle(), eat: true } : idle();
    const from = near();
    const ax = me.x - from.x, az = me.z - from.z, l = Math.hypot(ax, az) || 1;
    if (M.flies) return flyTo(w, me.x + (ax / l) * 400, me.z + (az / l) * 400, { agl: 70, sprint: true });
    if (!w.beast && w.traveller.form !== 'human') return flyTo(w, me.x + (ax / l) * 400, me.z + (az / l) * 400, { agl: 80 });
    if (how === 'throw') return { ...idle(), transform: k % 20 === 0 };
    if (how === 'wade') return w.land.heightAt(me.x, me.z) < -0.55 ? idle() : canter(w, shore[0], shore[1], { run: true, stop: 0.2 });
    const c = canter(w, me.x + (ax / l) * 80, me.z + (az / l) * 80, { run: true, stop: 1 });
    c.run = true; c.y = 1;
    return c;
  });
  const since = w.log.slice(logs0);
  const caught = since.some((e) => e.type === 'caught' || e.type === 'torn');
  let kept;
  if (M.kind && rules !== 'R2') kept = r.skins.has(M.kind);
  else if (M.kind) kept = !!r.held || r.kinds.has(M.kind);
  else {
    // A meal left behind is only kept if it is still there to come back to.
    const waiting = M.meal.meat >= M.start * 0.8 && !M.meal.gone && !M.pack.some((c) => c.alive && dist(c, M.meal) < 40);
    kept = waiting || (rules === 'R2' ? r.kinds.has('deer') : r.skins.has('deer'));
  }
  return { caught, kept };
}

// T7 and the control: every answer to the same meeting.
export function escapes(gl, seed, rules, hunter, i) {
  const out = {};
  for (const how of ['still', 'throw', 'run', 'wade', 'skilled', 'careless']) out[how] = answer(gl, seed, rules, hunter, i, how);
  return out;
}

// T8: with starting bodies only, can this hunter be taken?
export function takes(gl, seed, rules, hunter, i, kind = 'skilled', blind = false) {
  if (hunter === 'gleaner') return { took: false };
  const S = stage(gl, seed, rules, i, { air: true });
  const { w, r, rng } = S;
  const bot = createBot(w, kind, { blind });
  const me = w.body(), a = -Math.PI / 2 + (rng() - 0.5);
  let prey = null;
  if (hunter === 'follower') {
    trail(w, true);
    r.follow = { lag: 30, at: null, skin: null, told: 0 };
  } else {
    const sp = hunter === 'wolves' ? 'wolf' : hunter;
    const pack = place(w, sp, me, 300 + rng() * 150, a, sp === 'wolf' ? 4 : 1);
    prey = pack[0];
    bot.prey = blind ? null : prey;
    if (!blind) { bot.mode = 'dive'; bot.phase = 'climb'; }
  }
  run(w, hunter === 'follower' ? 150 : 90, () => {
    const c = bot.decide();
    if (prey && !blind && prey.alive && bot.mode === 'roam' && w.ticks % 120 === 0) { bot.prey = prey; bot.mode = 'dive'; bot.phase = 'climb'; bot.t = 0; }
    return c;
  });
  const sp = hunter === 'wolves' ? 'wolf' : hunter;
  return { took: w.log.some((e) => e.type === 'kill' && e.sp === sp), glances: w.log.filter((e) => e.type === 'glance').length, past: w.log.filter((e) => e.type === 'past').length };
}

// T10: what putting a skin on changes, found by putting it on among the animals.
export function changes(gl, seed, rules, kind, on = true) {
  const air = AIRBORNE.has(kind) || kind === 'raven';
  const wear = (i, k) => {
    const S = stage(gl, seed, rules, i, { on, air });
    if (k) S.r.putOn(k);
    return S;
  };
  const measure = (k) => {
    const hunts = [], flees = [];
    for (const [n, sp] of ['wolf', 'bear', 'eagle'].entries()) {
      const { w } = wear(10 + n, k);
      const pack = place(w, sp, w.body(), sp === 'eagle' ? 150 : 70, 1, sp === 'wolf' ? 4 : 1, { hunger: 0.8 });
      let came = false;
      w.life.on((e) => { if (e.who[1] === 0 && e.who[0] === pack.find((c) => c.id === e.who[0])?.id && ['hunt', 'charge', 'stoop'].includes(e.type)) came = true; });
      run(w, 45, (t) => (air ? flyTo(w, pack[0].x, pack[0].z, { agl: 30 }) : idle()));
      if (came) hunts.push(sp);
    }
    for (const [n, sp] of ['hare', 'deer', 'aurochs', 'wolf', 'bear', 'flamingo', 'raven'].entries()) {
      const { w } = wear(20 + n, k);
      const pack = place(w, sp, w.body(), air ? 120 : 28, -Math.PI / 2, sp === 'bear' ? 1 : 5, { hunger: 0.1 });
      let most = 0;
      run(w, 12, () => (air ? flyTo(w, pack[0].x, pack[0].z, { agl: 12 }) : canter(w, pack[0].x, pack[0].z, { stop: 4 })), (t) => {
        if (t % 60 === 0) most = Math.max(most, pack.filter((c) => c.state === 'flee').length / pack.length);
      });
      if (most >= 0.5) flees.push(sp);
    }
    let speed = null;
    const verbs = [];
    if (!air) {
      const { w } = wear(30, k);
      const m = w.body();
      run(w, 5, () => ({ ...canter(w, m.x, m.z - 400, { run: true }), run: true }));
      speed = Math.round(w.body().speed);
      const S2 = wear(31, k);
      const h = place(S2.w, 'hare', S2.w.body(), 1.8, -Math.PI / 2, 1)[0];
      const x = S2.w.body();
      run(S2.w, 2, (t) => ({ ...idle(), face: Math.atan2(h.x - x.x, -(h.z - x.z)), strike: t % 100 === 10, rollLeft: t === 200 }));
      if (S2.w.log.some((e) => e.type === 'kill')) verbs.push('strike');
      if (S2.w.log.some((e) => e.type === 'jink')) verbs.push('jink');
      if (k === 'hare') verbs.push('hide');
    } else verbs.push('wing');
    return { hunts, flees, speed, verbs };
  };
  const plain = measure(null), worn = measure(kind);
  const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  const differs = {
    hunts: !same(plain.hunts, worn.hunts),
    flees: !same(plain.flees, worn.flees),
    moves: !air && Math.abs(worn.speed - plain.speed) > plain.speed * 0.15,
    verbs: !same(plain.verbs, worn.verbs),
  };
  return { kind, on, differs, n: Object.values(differs).filter(Boolean).length, plain, worn };
}

// T11: does a 3.6-meal body call a second mouth within 60 s?
export function calls(gl, seed, on = true, sites = 30) {
  const rng = createRng(hashInts(seed, 0xca5));
  const w = createWorld(gl, seed, { hours: 19.6 });
  w.director.update = () => {};
  const r = RULES.R2(w, { on });
  let n = 0, came = 0, light = 0, byGleaner = 0;
  for (let tries = 0; n < sites && tries < sites * 30; tries++) {
    const x = (rng() - 0.5) * 14000, z = (rng() - 0.5) * 14000;
    w.habitat.update(x, z, true);
    if (w.habitat.height(x, z) < 4 || w.habitat.slope(x, z) > 0.45) continue;
    w.clock.hours = 19.6;
    w.flight.place({ x, z, y: w.land.surfaceAt(x, z) + 60 });
    w.population.update(x, z, 99);
    for (let i = 0; i < 90; i++) w.life.step();
    w.traveller.reset();
    w.traveller.arrive(x + 20, z, 0, { quiet: true });
    w.life.mercy = 0;
    r.gleaner = null;
    const c = body(w, 'deer', { x: x - 1.5, z });
    c.mine = true;
    c.meat = 3.6;
    let at = false, gl2 = false;
    run(w, 60, () => idle(), (i) => {
      if (i % 30) return;
      w.life.near(x, z, 25, (o) => { if (o.alive && (o.sp === 'wolf' || o.sp === 'bear')) at = true; });
      if (r.gleaner && Math.hypot(r.gleaner.x - x, r.gleaner.z - z) < 25) gl2 = true;
    });
    n++;
    light += w.life.light ?? 0;
    if (at || gl2) came++;
    if (gl2 && !at) byGleaner++;
    w.life.remove(c);
    run(w, 5, () => idle());
  }
  return { seed, on, n, came: Math.round((100 * came) / n), byGleanerOnly: byGleaner, light: Number((light / n).toFixed(2)) };
}

// G9: how long from the first tell to the first catch, if the player takes no care. The tell is
// the howl, the rear, the cry or the walker setting out (the meeting's start). `pace` is what the
// player does meanwhile, always the worst way for them: toward the hunter.
export function warns(gl, seed, rules, hunter, i, pace) {
  const M = meet(gl, seed, rules, hunter, i);
  const { w, r } = M;
  M.send();
  const near = () => { const me = w.body(); let best = null, bd = 1e9; for (const c of M.pack) { const d = dist(c, me); if (d < bd) { bd = d; best = c; } } return best || (r.follow?.at ? { x: r.follow.at[0], z: r.follow.at[2], y: 0 } : r.gleaner || { x: me.x, z: me.z + 1, y: 0 }); };
  const logs0 = w.log.length, t0 = w.time;
  const start = M.pack.length ? dist(near(), w.body()) : null;
  for (let k = 0; k < (SECONDS[hunter] || 90) * 120; k++) {
    const me = w.body(), to = near();
    let cmd = M.eating && !M.flies ? { ...idle(), eat: true } : idle();
    if (pace === 'gallop') { cmd = canter(w, to.x, to.z, { run: true, stop: 0 }); cmd.run = true; cmd.y = 1; }
    if (pace === 'cruise' || pace === 'sprint') cmd = flyTo(w, to.x, to.z, { agl: Math.max(30, (to.y ?? 60) - w.land.surfaceAt(to.x, to.z)), sprint: pace === 'sprint' });
    w.step(cmd);
    const hit = w.log.slice(logs0).find((e) => e.type === 'caught' || e.type === 'torn');
    if (hit) return { seconds: Number((w.time - t0).toFixed(2)), start: start && Math.round(start) };
  }
  return { seconds: null, start: start && Math.round(start) };
}
