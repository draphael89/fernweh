// Track 6, beasts (docs/unbound.md, docs/unbound/beasts.md): the great dragon.
//
// One dragon lives in the world: it keeps a summit near home, sails round it, comes down onto it
// and breathes at the sky. Come near it, strike it or call it (O) and it fights. ./dragon-mind.js
// says where it is, which clip it plays and what it is about to do; this file turns that into a
// body that can be hit, harm, fire, sound and a picture.
//
// It is a combatant like every other foe. Its body is many small ones, one for each stretch of a
// posed hurtbox (src/render/dragon-pose.js), all sharing one health: whatever reaches the place
// its neck or its tail really is hurts it, and no attack or spell needs to know it is a dragon.
// Its own blows are dealt through combat.damage() from the posed body itself (the mouth, the
// tail, the cone of its breath), each after a warning sent as `beasts:windup`. Its fire blackens
// and lights the land through S.blast(), and never ground that is held.
import { Dragon } from '../../render/dragon.js';
import { makeDragon, poseDragon, layDragon, weighLean, propDragon, dragonGround, dragonMouth, dragonHurtboxes, dragonBreath } from '../../render/dragon-pose.js';
import { createDragonMind, DRAGON } from './dragon-mind.js';
import { cry, CRIES } from './voice.js';
import { clamp, wrap, bearingTo, V, Q } from '../../core/math.js';

const TICK = 1 / 120;
const TEAM = 'beast';
const GUARD_REACH = 700;      // held ground is asked about this far round, and the answer kept while the fight stays inside it
/** @type {[RegExp, string][]} */
const GROUPS = [[/^head/, 'head'], [/^neck/, 'neck'], [/^tail/, 'tail'], [/^(humerus|radius)/, 'wing'], [/^(thigh|shin|hock|foot|arm|forearm|paw)/, 'leg']];
const groupOf = (bone) => (GROUPS.find(([re]) => re.test(bone)) ?? [null, 'body'])[1];

// The summit it keeps: the best peak in sight of the waking place, tall, clear of held ground,
// and far enough off that nobody meets it without meaning to. And its beat: a round of sky
// between the two, where the one who wakes sees it sailing. With them, the heights of the
// country about, coarsely, for when it flies where the game keeps none (far from the player).
function findHome(S) {
  // Where a new world is first seen from: the waking place, looking at the arch of home.
  const { land } = S.game, spawn = S.game.wonders?.departure ?? S.game.spawn, L = DRAGON.lair;
  const N = 2 * Math.round(L.far / L.step) + 1, half = (N - 1) / 2;
  /** @type {[number, number][]} */
  const points = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) points.push([spawn.x + (i - half) * L.step, spawn.z + (j - half) * L.step]);
  const h = land.query(points, 24).map((p) => p.h);
  const at = (i, j) => (i < 0 || j < 0 || i >= N || j >= N ? -1e9 : h[j * N + i]);
  const tops = [];
  for (let j = 2; j < N - 2; j++) {
    for (let i = 2; i < N - 2; i++) {
      const here = at(i, j), [x, z] = points[j * N + i], far = Math.hypot(x - spawn.x, z - spawn.z);
      if (here < L.least || far < L.near || far > L.far) continue;
      let top = true;
      for (let dj = -2; dj <= 2 && top; dj++) for (let di = -2; di <= 2; di++) if (at(i + di, j + dj) > here) { top = false; break; }
      if (!top) continue;
      // Ahead of the one who wakes, it is seen in the first moments.
      const off = Math.abs(wrap(bearingTo(spawn.x, spawn.z, x, z) - (spawn.yaw ?? 0)));
      tops.push({ x, z, y: here, score: here * (1.3 - 0.6 * off / Math.PI) - far * 0.05 });
    }
  }
  tops.sort((a, b) => b.score - a.score);
  const coarse = (x, z) => {
    const u = (x - spawn.x) / L.step + half, v = (z - spawn.z) / L.step + half, i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= N - 1 || j >= N - 1) return null;
    const fu = u - i, fv = v - j;
    return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
  };
  let lair = null;
  for (const t of tops.slice(0, 24)) {
    if (S.terrain.held(t.x, t.z, L.clearOf).length) continue;
    lair = { x: t.x, z: t.z, y: S.terrain.query([[t.x, t.z]])[0] };
    break;
  }
  if (!lair) {
    // A world with no such peak: it keeps the air over the highest ground there is.
    let best = 0;
    for (let k = 1; k < h.length; k++) if (h[k] > h[best]) best = k;
    lair = { x: points[best][0], z: points[best][1], y: Math.max(h[best], 0) + 60 };
  }
  // The beat: in the first picture of the world (a little to one side of the way the waker
  // looks), over the lowest country there, so that it sails near the eye's own height, and well
  // off the arch of home, which everyone flies through first.
  const B = DRAGON.beat, arch = S.game.homeArch?.pos ?? null;
  let beat = null, least = Infinity;
  for (const from of B.from) {
    for (let off = -B.aside; off <= B.aside + 1e-6; off += 0.1) {
      const a = (spawn.yaw ?? 0) + off, x = spawn.x + Math.sin(a) * from, z = spawn.z - Math.cos(a) * from;
      if (Math.abs(off) < B.aside * 0.5 || Math.hypot(x - lair.x, z - lair.z) < 900) continue;
      if (arch && Math.hypot(x - arch[0], z - arch[2]) < B.clearOf) continue;
      let top = 0;
      for (let k = 0; k < 16; k++) for (const r of [0.5, 1, 1.4]) top = Math.max(top, coarse(x + Math.sin(k * Math.PI / 8) * B.r * r, z - Math.cos(k * Math.PI / 8) * B.r * r) ?? 0);
      if (top < least) { least = top; beat = { x, z, y: top + B.up, r: B.r }; }
    }
  }
  return { lair, beat, coarse };
}

/** @param {any} S the shared services */
export async function create(S) {
  const stub = { name: 'beasts', renderers: { solids: [], veils: [], overlays: [] } };
  /** @type {any} */
  let view;
  try {
    view = await Dragon.load(S.game.gl);
  } catch (e) {
    console.error('unbound beasts: the dragon could not be made, and the mode goes on without it:', e);
    return stub;
  }
  const { keys, player, combat, fx, audio, hud, bus, time, terrain, blast } = S;
  const { land } = S.game;
  const D = DRAGON, clips = view.body.rig.clips;
  const rules = makeDragon(view.header);       // posed for the rules, apart from the one the picture poses
  const { lair, beat, coarse } = findHome(S);
  // The land is kept only about the player (docs/unbound.md, S.terrain): beyond that it flies by
  // the coarse heights taken when the world was made, and past those the mind is told it does not know.
  const ground = (x, z) => {
    const f = player.feet();
    return Math.hypot(x - f[0], z - f[2]) > 3900 ? coarse(x, z) : land.heightAt(x, z);
  };
  // Where the mouth is as the bite strikes, from the posed body itself.
  poseDragon(rules, { pos: [0, 0, 0], clip: 'bite', time: D.bite.hit });
  const struckAt = dragonMouth(rules, { pos: [0, 0, 0] }).pos;
  const mind = createDragonMind({ clips, rng: S.rng('beasts:dragon'), ground, lair, beat, measures: { bite: [-struckAt[2], struckAt[1]] } });
  const m = mind.m;

  keys.bind('summon', { codes: ['KeyO'], owner: 'beasts', says: 'Call the dragon' });
  keys.bind('banish', { codes: ['Quote'], owner: 'beasts', says: 'Send the dragon home' });

  // ------------------------------------------------------------ its one health, and its many bodies
  const pool = { hp: D.hp, alive: true };
  let poise = 0, poiseFull = D.poise.full, hurtAt = -99, flash = 0, diedAt = -99, peaceUntil = 0;
  /** @type {{ box: number, t: number, r: number, group: string, at: number[], c: any }[]} */
  const parts = [];
  /** @type {any[]} */
  let boxes = [];
  let mouth = { pos: [0, 0, 0], dir: [0, 0, -1] };
  /** @type {any} */
  let breath = null;
  // One blow, however wide, lands on it once: for the rest of this tick nothing more reaches it.
  const shieldAll = () => { for (const p of parts) p.c.safeUntil = Math.max(p.c.safeUntil, time.now + TICK * 0.5); };

  function struck(part, hit, told) {
    shieldAll();
    if (told.dealt <= 0) return;
    const worth = D.parts[part.group] * (m.exposed ? D.down.exposed : 1);
    // What a blow is worth by where it lands. It is the blow itself that kills, never this.
    if (!told.killed) pool.hp = clamp(pool.hp - told.dealt * (worth - 1), 1, D.hp);
    hurtAt = time.now;
    flash = 1;
    bus.emit('beasts:hit', { part: part.group, dealt: told.dealt * worth, hp: pool.hp, by: hit.by ?? null, kind: hit.kind ?? null });
    if (told.killed) return;
    mind.provoke('struck');
    if (pool.hp < D.hp * D.enrage) mind.enrage(true);
    // Poise: blows about the head fill it, and the heaviest wherever they land.
    const heavy = told.dealt >= D.poise.heavyFrom;
    poise += told.dealt * Math.max(D.poise[part.group] ?? D.poise.other, heavy ? D.poise.heavy : 0);
    if (poise >= poiseFull && mind.stagger()) {
      poise = 0;
      poiseFull += D.poise.grow;
      time.hitstop(8);
      fx.impact({ ticks: 4 });
    }
  }

  function died() {
    diedAt = time.now;
    mind.die();
  }

  function embody(state) {
    poseDragon(rules, state);
    boxes = dragonHurtboxes(rules, state);
    mouth = dragonMouth(rules, state);
    breath = dragonBreath(rules, state);
    if (!parts.length) {
      boxes.forEach((b, i) => {
        const long = V.dist(b.a, b.b), r = Math.max(b.ra, b.rb);
        const n = clamp(Math.round(long / (1.5 * r)), 1, 5);
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          parts.push({ box: i, t, r: (b.ra + (b.rb - b.ra) * t) * 1.12, group: groupOf(b.bone), at: [0, 0, 0], c: null });
        }
      });
      for (const [i, p] of parts.entries()) {
        p.c = combat.add({
          id: `dragon:${i}`, kind: 'dragon', name: D.name, team: TEAM, radius: p.r, height: p.r * 2, mass: 60000, maxHp: D.hp,
          at: () => p.at, onHit: (hit, told) => struck(p, hit, told), onDeath: died,
        });
        // Every one of them is the same animal: one health, one life.
        Object.defineProperties(p.c, {
          hp: { get: () => pool.hp, set: (v) => { pool.hp = v; }, enumerable: true, configurable: true },
          alive: { get: () => pool.alive, set: (v) => { pool.alive = v; }, enumerable: true, configurable: true },
          part: { value: p.group, enumerable: true },
        });
      }
    }
    for (const p of parts) {
      const b = boxes[p.box];
      p.at = [b.a[0] + (b.b[0] - b.a[0]) * p.t, b.a[1] + (b.b[1] - b.a[1]) * p.t - p.r, b.a[2] + (b.b[2] - b.a[2]) * p.t];
    }
  }
  const body = () => parts.find((p) => p.group === 'body')?.c ?? null;
  const others = { where: (c) => c.kind !== 'dragon' };

  // ------------------------------------------------------------ held ground
  // The guards about a place are asked for seldom (it may ask the GPU) and kept while the fight stays near.
  /** @type {any[]} */
  let guards = [];
  /** @type {number[] | null} */
  let guardsAt = null;
  function heldAt(x, z, r) {
    if (!guardsAt || Math.hypot(x - guardsAt[0], z - guardsAt[1]) > GUARD_REACH - r - 20) {
      guards = terrain.held(x, z, GUARD_REACH);
      guardsAt = [x, z];
    }
    return guards.some((g) => {
      const dx = g.b[0] - g.a[0], dz = g.b[1] - g.a[1], l = dx * dx + dz * dz;
      const t = l ? clamp(((x - g.a[0]) * dx + (z - g.a[1]) * dz) / l) : 0;
      return Math.hypot(x - g.a[0] - dx * t, z - g.a[1] - dz * t) < r + g.r;
    });
  }

  // ------------------------------------------------------------ harm
  const stats = { burns: 0, spared: 0, hurts: 0, windups: 0, deaths: 0, called: 0, lit: 0, fires: 0 };
  let fireTick = 0, burnTick = 0, breathBurns = 0;
  /** @type {{ plan: any, at: number[] } | null} */
  let grave = null;
  // How near the player is to something that shakes the ground: 1 within `full` m, nothing past `gone`.
  const near = (at, full, gone) => clamp(1 - (V.dist(at, player.middle()) - full) / (gone - full));

  function deal(c, hit) {
    const done = combat.damage(c, { by: body(), name: D.name, ...hit });
    if (!done.blocked && c === player.combatant) {
      stats.hurts++;
      bus.emit('beasts:strike', { attack: hit.attack ?? hit.kind, dealt: done.dealt, tick: time.ticks });
    }
    return done;
  }

  // The tick a strike can first hurt is told once, so that a judge can set it beside its warning.
  /** @type {any} */
  let opened = null;
  function opens(A, attack) {
    if (opened === A) return;
    opened = A;
    bus.emit('beasts:open', { attack, tick: time.ticks });
    swung(attack);
  }
  // The fight's own word for it (docs/unbound/controls.md): the blow that was warned of is on its way.
  let due = -1;
  const swung = (attack) => { due = -1; bus.emit('strike', { c: body(), attack }); };

  // What its open strike touches, by the posed body itself.
  function strikes(A) {
    opens(A, A.kind);
    if (A.kind === 'bite') {
      const B = D.bite;
      for (const { c } of combat.sphere(mouth.pos, B.reach, others)) {
        if (A.victims.has(c)) continue;
        A.victims.add(c);
        deal(c, { amount: B.damage, kind: 'bite', from: V.mad(mouth.pos, mouth.dir, -6), knock: B.knock, lift: B.lift, stagger: B.stagger, heavy: true, at: [...mouth.pos] });
      }
    } else if (A.kind === 'tail' || A.kind === 'swoop') {
      const W = D[A.kind], tail = A.kind === 'tail';
      for (const b of boxes) {
        // The tail sweeps with the tail; a swoop strikes with everything but the sails.
        if (tail ? !/^tail/.test(b.bone) : /^(humerus|radius)/.test(b.bone)) continue;
        for (const { c, at } of combat.segment(b.a, b.b, Math.max(b.ra, b.rb) + W.reach, others)) {
          if (A.victims.has(c)) continue;
          A.victims.add(c);
          deal(c, { amount: W.damage, kind: tail ? 'tail' : 'swoop', from: [m.pos[0], at[1] - 2, m.pos[2]], knock: W.knock, lift: W.lift, stagger: W.stagger, heavy: true, at });
        }
      }
    }
  }

  // What its breath leaves on the ground is one fire, carried along with it and left burning
  // where the breath stopped; off water, one cloud of steam (docs/unbound/fx.md: a fire is two
  // bodies of air and there are ten in all, so never one to each step of it).
  /** @type {{ at: number[], end: () => void } | null} */
  let blaze = null;
  /** @type {{ at: number[] } | null} */
  let steam = null;
  /** @type {any} */
  let blazeOf = null, steamOf = null;
  const quench = () => { blaze?.end(); blaze = null; };

  // Its breath: whoever is in the body of the fire, and the ground the fire reaches.
  function burns(dt) {
    fireTick -= dt;
    burnTick -= dt;
    if (!breath) breathBurns = 0;
    if (m.attack?.kind !== 'fire' || !breath || breath.ended >= 0 || breath.power <= 0.2) return;
    const F = D.fire, cone = breath.cone;
    const long = V.dist(cone.a, cone.b);
    if (long < 2) return;
    opens(m.attack, 'fire');
    // The land stops it: nothing burns behind the place the fire strikes the ground.
    const met = terrain.ray(cone.a, breath.dir, long);
    const reach = met ? Math.min(long, met.t + F.past) : long, end = V.mad(cone.a, breath.dir, reach);
    if (fireTick <= 0) {
      fireTick = F.every;
      for (const { c, t, d } of combat.segment(cone.a, end, cone.rb, others)) {
        const wide = (cone.ra + (cone.rb - cone.ra) * (t * reach / long)) * F.core;
        if (d > wide) continue;
        deal(c, { amount: F.dps * F.every, kind: 'fire', from: [...cone.a], at: combat.middle(c) });
      }
    }
    if (met && burnTick <= 0) {
      burnTick = F.burnEvery;
      const [x, y, z] = met.at;
      if (met.kind !== 'land') {
        quench();
        fx.particles('drop', 26, [x, y + 0.5, z], { spread: 7, up: 9, size: 0.6, life: 1.6, colour: [0.9, 0.94, 1], alpha: 0.6, drag: 0.8, fall: 6, radius: F.burn * 0.5 });
        if (steamOf !== m.attack) {
          steamOf = m.attack;
          steam = fx.column([x, y, z], { radius: F.burn, height: 34, life: 6, kind: 'steam', rise: 8, cap: 0.1 }) ?? null;
        } else if (steam) { steam.at[0] = x; steam.at[2] = z; }
      } else if (heldAt(x, z, F.burn + F.clearOf)) {
        // Held ground is not burnt: the fire breaks on it, and none is left standing there.
        quench();
        stats.spared++;
        fx.particles('spark', 10, [x, y + 0.6, z], { spread: 6, up: 5, size: 0.1, life: 0.5, colour: fx.HUES.gold, glow: 2.6, drag: 2, fall: 8, radius: 3 });
      } else {
        stats.burns++;
        // The land's share of it only: who stands there was burnt above, once, by the fire itself.
        const alight = !heldAt(x, z, F.wild);
        if (alight) stats.lit++;
        blast({ at: [x, y, z], radius: F.burn, damage: 0, fling: 0, by: body(), kind: 'fire', fell: true, scorch: true, fire: alight, shock: false, startle: breathBurns === 0, fx: false, sound: false, heavy: false });
        breathBurns++;
        // A standing fire is a wall of flame taller than a house, and blinding from inside: it is
        // carried where the breath strikes clear of the eye, and put out where the eye is in it,
        // so that whoever is burnt still sees what comes next. (The picture and the ear only.)
        if (V.dist(S.game.camera.sample(1).pos, [x, y, z]) < F.blind) quench();
        else if (blazeOf !== m.attack || !blaze) {
          quench();
          blazeOf = m.attack;
          blaze = fx.fire([x, y, z], { radius: F.blaze, life: F.linger + F.breath, power: 0.9 }) ?? null;
          stats.fires++;
        } else { blaze.at[0] = x; blaze.at[1] = y; blaze.at[2] = z; }
        // What it has passed over still flickers for a moment behind the fire that is carried.
        fx.particles('flame', 16, [x, y + 0.8, z], { spread: 5, up: 6, size: 2.6, life: 1.1, colour: fx.HUES.ember, alpha: 0.85, grow: 2.6, glow: 3, drag: 1.4, fall: -2.5, radius: F.burn * 0.6 });
      }
    }
  }

  // Its own great blows on the ground (a fall, the crash of its death) never hurt itself.
  function quake(at, how) {
    shieldAll();
    return blast({ at, by: body(), kind: 'blast', fire: false, ...how });
  }

  // ------------------------------------------------------------ what is seen and heard of what it does
  const groundAt = (x, z) => Math.max(terrain.height(x, z), 0);
  function ringAt(at, r, life, colour = fx.HUES.blood) {
    const on = [at[0], groundAt(at[0], at[2]) + 0.35, at[2]];
    fx.ring(on, { from: r, to: Math.max(r * 0.12, 0.6), life, width: clamp(r * 0.09, 0.5, 2.2), colour, power: 3.4 });
    fx.ring(on, { from: r, to: r * 1.03, life, width: clamp(r * 0.04, 0.25, 1), colour: fx.HUES.ember, power: 2.4 });
  }
  // Its own voice (./voice.js), from its mouth, through the door the game keeps for voices made
  // elsewhere. What was asked for is written down whether or not sound is running (a page
  // stepped by hand has none), so that when it cries, and for how long, can be judged without ears.
  const chance = S.rng('beasts:voice');
  /** @type {{ name: string, tick: number, distance: number, seconds: number, heard: boolean }[]} */
  const cries = [];
  function utter(name, how = {}) {
    const from = audio.heardFrom(mouth.pos), all = { ...CRIES[name], ...how };
    const v = from.distance < 4000 ? S.game.audio.voice?.((k) => cry({ ...k, chance }, k.ctx.currentTime + 0.02, { ...all, ...from })) ?? null : null;
    cries.push({ name, tick: time.ticks, distance: from.distance, seconds: all.seconds, heard: !!v });
    if (cries.length > 48) cries.shift();
  }
  // Its weight come down on the ground: dust at its feet, and from a hard landing a front of it
  // running out along the ground, clods thrown, and the thud of it heard from where it fell.
  function dust(at, strength, bare = false) {
    const k = near(at, 30, 500), wet = terrain.wet(at[0], at[2]);
    fx.particles('dust', 60 * strength, [at[0], at[1] + 0.6, at[2]], { spread: 16 + 10 * strength, up: 3, size: 2.8, vary: 0.8, life: 2.6, colour: fx.HUES.dust, alpha: 0.5, grow: 2.4, drag: 1.1, fall: 0.2, radius: 9, flat: true });
    if (strength >= 0.6 && !bare) {
      fx.wave(at, { reach: 30 + 26 * strength, power: 0.5 + 0.5 * strength, kind: wet ? 'water' : 'dust' });
      // Clods of turf, not boulders: it is a meadow it lands on.
      if (!wet) fx.debris(at, { n: Math.round(12 * strength), speed: 8 + 7 * strength, size: 0.2 + 0.1 * strength, kind: 'earth', up: 0.6, radius: 7, life: 5 });
    }
    audio.thud(at, { size: 2.5 + 2.5 * strength, hard: 14 + 26 * strength });
    if (k > 0) fx.shake(0.9 * strength * k, { tight: strength < 0.7 });
  }

  // Every blow of its own is said before it can land: what, and how long from now. It is said
  // twice: in its own words, and as the fight's `windup` (docs/unbound/controls.md), which the
  // eye and a dodge read of any foe.
  function warned(attack, warn, data = {}) {
    stats.windups++;
    const lands = time.now + warn;
    due = lands;
    bus.emit('beasts:windup', { attack, warn, lands, tick: time.ticks, ...data });
    bus.emit('windup', { c: body(), lands, attack, at: data.at ?? null });
  }

  // Its end, as it is seen and heard: the cry, the marked ground, the crash.
  function ends(name, e, under) {
    if (name === 'dying') {
      utter('pain', { size: 1.2, seconds: 1.6 });
      audio.at('serpent', m.pos, { size: 1 }, 3000);
      fx.shockwave(m.pos, { reach: 260, life: 1, strength: 1 });
      // Out of the air it will break the ground it falls on, and that ground is marked. Dying on the ground, nothing falls.
      if (!e.grounded) {
        warned('crash', D.crash.warn, { at: under });
        if (!terrain.wet(under[0], under[2])) ringAt(under, D.crash.radius, 2.2, fx.HUES.gold);
      }
    } else if (name === 'falling') {
      // The ground it will break is weighed while it falls, and not in the tick it lands.
      /** @type {[number, number]} */
      const to = [m.pos[0] + m.vel[0] / 1.5, m.pos[2] + m.vel[2] / 1.5];
      grave = e.wet || e.fell < D.crash.onGround * 2 || heldAt(to[0], to[1], terrain.reachOf(D.crash.crater.r)) ? null : { at: to, plan: terrain.planCrater({ at: to, ...D.crash.crater }) };
    } else if (name === 'crashed') {
      stats.deaths++;
      const held = heldAt(e.at[0], e.at[2], D.crash.radius), k = clamp(e.fell / 60, D.crash.least, 1);
      // What died on the ground only settles: no blow, no crater.
      const fallen = e.fell >= D.crash.onGround * 2;
      // Into the sea it is the blast's own tower of spray. On land it is no bomb: the ground is
      // broken and thrown, and the dust of it stands over the place and runs out along the ground.
      const done = fallen ? quake(e.at, {
        radius: D.crash.radius * k, damage: D.crash.damage * k, fling: D.crash.fling * k, heavy: true,
        crater: grave?.plan?.ok && !e.wet ? grave.plan : null, fell: !held, scorch: false, fx: !!e.wet,
      }) : { crater: null };
      grave = null;
      dust(e.at, fallen ? 1 : 0.5, true);
      swung('crash');
      if (fallen && !e.wet) {
        const C = D.crash, r = C.radius * k;
        fx.debris(e.at, { n: Math.round(46 * k), speed: 30 * k, size: 0.85, kind: 'earth', up: 0.72, radius: r * 0.3, life: 10 });
        fx.debris(e.at, { n: Math.round(14 * k), speed: 24 * k, size: 0.7, kind: 'rock', up: 0.8, radius: r * 0.22, life: 10 });
        fx.column(e.at, { radius: r * 0.7, height: r * 1.3, life: C.dust, kind: 'dust', rise: 9 + 8 * k, cap: 0.05, thick: 0.55 });
        fx.wave(e.at, { reach: r * 2.6, power: 0.8 + 0.5 * k, kind: 'dust' });
        fx.shockwave(e.at, { reach: r * 4, life: 0.8, strength: 0.9 * k });
        if (done.crater) audio.collapse(e.at, { seconds: 3.2, strength: 0.7 + 0.5 * k });
      }
      bus.emit('beasts:death', { at: e.at, crater: done.crater, wet: e.wet });
      S.say(`${D.name} is dead`, 5);
    }
  }

  /** @type {{ until: number, next: number, r: number } | null} */
  let following = null;
  function told(name, e) {
    const under = [m.pos[0], groundAt(m.pos[0], m.pos[2]), m.pos[2]];
    if (name === 'windup') {
      warned(e.attack, e.warn, { at: e.at ?? null, line: e.line ?? null });
      const hot = e.attack === 'breath' || e.attack === 'strafe';
      fx.light(mouth.pos, { colour: hot ? fx.HUES.ember : fx.HUES.blood, power: 16, reach: 70, life: e.warn + 0.1, rise: e.warn * 0.8 });
      if (e.attack === 'tail') { ringAt(e.at, e.radius, e.warn); utter('growl'); }
      else if (e.attack === 'bite') utter('growl', { seconds: 0.7 });
      else if (e.attack === 'swoop') {
        utter('roar', { pitch: 1.2, seconds: 1.1 });
        fx.ring(m.pos, { from: 4, to: 46, life: 0.5, width: 2, colour: fx.HUES.blood, power: 2.6, lie: 'wheel', yaw: m.yaw });
      } else if (e.attack === 'breath') utter('fire', { seconds: e.warn });   // the cry before the fire: it is part of the warning, and ends as the fire comes
      else if (e.attack === 'strafe') {
        // The line it will burn, laid on the ground before it comes.
        utter('fire', { size: 1.2, seconds: e.warn });
        const { from, to } = e.line, long = Math.hypot(to[0] - from[0], to[1] - from[1]), n = Math.ceil(long / 16);
        for (let i = 0; i <= n; i++) {
          const x = from[0] + (to[0] - from[0]) * (i / n), z = from[1] + (to[1] - from[1]) * (i / n);
          fx.ring([x, groundAt(x, z) + 0.35, z], { from: 7, to: 7.3, life: e.warn + i * 16 / e.speed, width: 0.7, colour: fx.HUES.ember, power: 3 });
        }
      }
    } else if (name === 'mark') {
      if (e.follow) following = { until: time.now + e.warn, next: 0, r: e.radius };
      else ringAt(e.at, e.radius, e.warn, e.attack === 'breath' ? fx.HUES.ember : fx.HUES.blood);
    } else if (name === 'roar') {
      utter('roar', { size: e.strength });
      audio.at('serpent', m.pos, { size: e.strength }, 2600);
      fx.shockwave(mouth.pos, { reach: 170 * e.strength, life: 0.8, strength: 0.6 * e.strength });
      const k = near(m.pos, 60, 700);
      if (k > 0) fx.shake(0.5 * e.strength * k);
    } else if (name === 'arrive') S.say(`${D.name} has come for you`, 3.5);
    else if (name === 'provoked') { if (e.why === 'seen') S.say(`${D.name} has seen you`, 3.5); }
    else if (name === 'leaves') S.say(`${D.name} turns for home`, 3.5);
    else if (name === 'enraged') { utter('roar', { size: 1.5, seconds: 2.2 }); fx.shockwave(mouth.pos, { reach: 220, life: 0.9, strength: 0.9 }); }
    else if (name === 'touch') dust(e.at, e.soft ? 0.45 : 1);
    else if (name === 'takeoff') dust(e.at, e.soft ? 0.35 : 0.7);
    else if (name === 'staggered') {
      // It will come down where it hangs: the ground under it is marked while it falls.
      utter('pain');
      warned('slam', D.slam.warn, { at: under });
      ringAt(under, D.slam.radius, 1.2, fx.HUES.gold);
    } else if (name === 'slam') {
      const held = heldAt(e.at[0], e.at[2], D.slam.radius), hard = clamp((e.speed - D.slam.least) / 24);
      // It hurts who it falls on only if it fell from a height.
      quake(e.at, { radius: D.slam.radius, damage: D.slam.damage * hard, fling: D.slam.fling * hard, fell: !held, scorch: false, heavy: false, fx: false, sound: hard > 0 });
      dust(e.at, 1);
      swung('slam');
      if (!terrain.wet(e.at[0], e.at[2])) fx.column(e.at, { radius: D.slam.radius * 0.8, height: 22, life: 5, kind: 'dust', rise: 7, cap: 0.05, thick: 0.4 });
      fx.shockwave(e.at, { reach: 120, life: 0.7, strength: 0.8 });
    } else if (name === 'rights') utter('roar', { size: 0.7, seconds: 1.1 });
    else ends(name, e, under);
    bus.emit(`beasts:${name === 'windup' ? 'act' : name}`, { ...e, tick: time.ticks });
  }

  // The mark that follows whoever it means to burn, until its mind is made up.
  function follow() {
    if (!following) return;
    const at = m.act?.name === 'breath' ? m.act.at : m.act?.sub?.name === 'breath' ? m.act.sub.at : null;
    if (!at || time.now >= following.until) { following = null; return; }
    if (time.now < following.next) return;
    following.next = time.now + 0.1;
    const left = following.until - time.now, y = groundAt(at[0], at[2]) + 0.35;
    // Round one in the air it is a wheel about them; on the ground it lies there.
    const high = at[1] - y > 6;
    fx.ring(high ? at : [at[0], y, at[2]], {
      from: following.r * (0.5 + 0.8 * left), to: following.r * (0.4 + 0.8 * left), life: 0.2, width: 0.7, colour: fx.HUES.gold, power: 3,
      lie: high ? 'wheel' : 'flat', yaw: bearingTo(at[0], at[2], m.pos[0], m.pos[2]),
    });
  }

  // Its wings are heard, and near the ground they raise the dust.
  let beatWas = 0;
  function wings() {
    const beats = m.clip === 'flap' || m.clip === 'hover' ? clips[m.clip] : null;
    if (!beats) { beatWas = 0; return; }
    const t = m.time % beats.seconds, at = beats.events.down ?? 0;
    if (beatWas < at && t >= at) {
      const k = near(m.pos, 40, 620);
      if (k > 0) audio.play('flap', { strength: clamp(0.25 + 0.75 * k) });
      const g = groundAt(m.pos[0], m.pos[2]);
      if (m.pos[1] - g < 34 && k > 0) fx.particles('dust', 22, [m.pos[0], g + 0.5, m.pos[2]], { spread: 20, up: 1.5, size: 2.4, vary: 0.8, life: 1.8, colour: fx.HUES.dust, alpha: 0.32, grow: 2.2, drag: 1.2, fall: 0.2, radius: 14, flat: true });
    }
    beatWas = t;
  }

  // ------------------------------------------------------------ who it fights
  /** @type {number[] | null} */
  let feetWas = null;
  function target(dt) {
    const feet = player.feet(), pos = player.middle();
    const vel = feetWas ? V.scale(V.sub(feet, feetWas), 1 / dt) : [0, 0, 0];
    feetWas = feet;
    const clear = player.clear(), form = player.form;
    return {
      pos, feet, vel: V.len(vel) > 260 ? [0, 0, 0] : vel, clear,
      air: form === 'bird' ? clear > 5 : clear > 14,
      ok: player.alive && player.fallen === null && form !== 'dolphin',
    };
  }
  // It does not stand over one it has put down: it draws off, and comes again when they have risen.
  bus.on('fallen', () => { mind.breather(D.peace); });
  bus.on('respawn', () => { peaceUntil = time.now + D.peace; mind.breather(D.peace); });

  /** @type {any} */
  let now = null;
  /** @type {any} */
  let was = null;

  function reborn() {
    // What lay dead goes to ash, and another keeps the summit.
    if (mind.mode === 'dead') fx.particles('dust', 90, m.pos, { spread: 14, up: 6, size: 5, vary: 0.8, life: 4, colour: fx.HUES.smoke, alpha: 0.5, grow: 2, drag: 0.9, fall: -1.2, radius: 16 });
    pool.hp = D.hp;
    pool.alive = true;
    poise = 0;
    poiseFull = D.poise.full;
    flash = 0;
    mind.reborn();
    was = null;
  }

  function call() {
    const f = player.feet();
    if (mind.mode === 'engage') { S.say(`${D.name} is already upon you`, 2.5); return false; }
    if (player.form === 'dolphin') { S.say('It will not come to the sea', 2.5); return false; }
    stats.called++;
    if (mind.mode === 'dead' || mind.mode === 'gone' || mind.mode === 'dying') reborn();
    // From far off it is not waited for: it is already on its way, out of the sky.
    if (Math.hypot(m.pos[0] - f[0], m.pos[2] - f[2]) > D.called.from) {
      const a = bearingTo(f[0], f[2], lair.x, lair.z);
      const at = [f[0] + Math.sin(a) * D.called.from, 0, f[2] - Math.cos(a) * D.called.from];
      at[1] = Math.max(groundAt(at[0], at[2]), f[1]) + D.called.up;
      Object.assign(m, { pos: at, vel: [0, 0, 0], yaw: wrap(a + Math.PI), pitch: 0, roll: 0, speed: D.fast });
      mind.play('flap', 0);
      was = null;
    }
    peaceUntil = 0;
    mind.provoke('called');
    utter('roar', { size: 0.9 });
    S.say(`${D.name} is called`, 3);
    return true;
  }

  // ------------------------------------------------------------ the picture
  let hidden = false, shownTick = -1, shownAlpha = 0;
  // Lying where it fell, its neck, tail, wings and legs are laid to the ground that is there: looked
  // at again every few ticks (the crater is cut under it, it settles, a spell breaks the ground;
  // less often once it has lain a while), and each look is come to by halves, so nothing of it jumps.
  const LAY = { every: 6, later: 30, settled: 600, toward: 0.5 };
  /** @type {Float32Array | null} */
  let laid = null;
  let laidAt = -1e9, laidSince = -1e9;
  const floor = (x, z) => Math.max(ground(x, z) ?? m.floor, 0);
  function lay(s) {
    if (!laid || time.ticks - laidAt > LAY.later * 4) laidSince = time.ticks;
    if (laid && time.ticks - laidAt < (time.ticks - laidSince > LAY.settled ? LAY.later : LAY.every)) return laid;
    const fresh = layDragon(rules, s, floor);
    if (!laid || time.ticks - laidAt > LAY.later * 4) laid = Float32Array.from(fresh, (v, i) => (i % 4 === 3 && v === 0 ? 1 : v));
    else for (let o = 0; o < laid.length; o += 4) {
      const none = fresh[o + 3] === 0, sign = fresh[o + 3] < 0 ? -1 : 1;
      let n = 0;
      for (let c = 0; c < 4; c++) { laid[o + c] += ((none ? (c === 3 ? 1 : 0) : fresh[o + c] * sign) - laid[o + c]) * LAY.toward; n += laid[o + c] * laid[o + c]; }
      n = 1 / Math.sqrt(n);
      for (let c = 0; c < 4; c++) laid[o + c] *= n;
    }
    laidAt = time.ticks;
    return laid;
  }
  // What is made of that this tick: laid in part as it comes to rest and as it gets up, and,
  // getting up, its legs kept out of the ground the cross-fade to standing would put them under.
  /** @type {Float32Array | null} */
  let fitted = null;
  function fit(s) {
    if (!(s.lay > 0) && !s.rising) return null;
    fitted = weighLean(s.lay > 0 ? lay(s) : null, s.lay, fitted ?? new Float32Array(rules.rig.count * 4));
    return s.rising ? propDragon(rules, s, floor, fitted) : fitted;
  }
  const snap = () => {
    const s = mind.state();
    return { ...s, pos: [...s.pos], vel: [...s.vel], aimAt: s.aimAt ? [...s.aimAt] : null, aim: s.aim ? [...s.aim] : null, rate: m.rate, lean: fit(s) };
  };
  // Between two ticks it is drawn part-way from one to the next, as the bird and the eye are.
  function shown(alpha) {
    if (!now) return null;
    // A frame of the same tick never goes back on the one before it (the world held still).
    if (time.ticks === shownTick) alpha = Math.max(alpha, shownAlpha);
    shownTick = time.ticks;
    shownAlpha = alpha;
    const a = was && V.dist(was.pos, now.pos) < 6 ? clamp(alpha) : 1, back = (1 - a) * TICK;
    const s = { ...now, hurt: flash };
    if (a < 1) {
      s.pos = V.lerp(was.pos, now.pos, a);
      s.quat = Q.slerp(was.quat, now.quat, a);
      if (was.clip === now.clip && now.time >= back) s.time = now.time - back * now.rate;
      if (s.from && was.from?.clip === s.from.clip) s.from = { clip: s.from.clip, time: Math.max(0, s.from.time - back) };
      if (was.aimAt && now.aimAt) s.aimAt = V.lerp(was.aimAt, now.aimAt, a);
      s.clock = now.clock - back;
      if (s.breathSince !== undefined && was.breathSince !== undefined) s.breathSince = Math.max(0, now.breathSince - back);
    }
    return s;
  }

  const bar = hud.bar(hud.panel('beast', 'top'), { label: D.name, foe: true });
  bar.el.hidden = true;
  /** @type {HTMLElement | null | undefined} */
  let theirs;
  // Combat's own bar names whoever the player last struck: while that is the dragon, one bar is enough.
  const doubled = () => {
    theirs ??= /** @type {HTMLElement | null} */ (hud.root.querySelector('#unbound-foe > div'));
    return !!theirs && !theirs.hidden && theirs.querySelector('.ub-label')?.textContent === D.name;
  };

  now = snap();
  embody(now);

  return {
    name: 'beasts',
    renderers: { solids: [view], veils: [], overlays: [view.fire] },
    input(cmd) {
      if (keys.tapped('summon')) call();
      if (keys.tapped('banish')) {
        if (mind.dismiss('sent', true)) utter('growl');
        else if (pool.alive) S.say(`${D.name} keeps to its summit until it is called`, 3);
      }
      return cmd;
    },
    step(dt) {
      const T = target(dt), mode = mind.mode;
      // It sees whoever comes near it, unless it was sent away or has just put them down.
      if ((mode === 'roost' || mode === 'home') && T.ok && !m.banished && time.now >= peaceUntil && V.dist(m.pos, T.pos) < D.notice) mind.provoke('seen');
      // Another keeps the summit once the dead one is left behind.
      if ((mode === 'dead' || mode === 'gone') && time.now - diedAt > D.again.after && V.dist(m.pos, T.pos) > D.again.away) reborn();
      mind.step(dt, T);
      was = now;
      now = snap();
      embody(now);
      for (const [name, e] of mind.drain()) told(name, e);
      if (pool.alive) {
        if (m.attack && m.attack.kind !== 'fire') strikes(m.attack);
        burns(dt);
        follow();
        wings();
        if (mind.mode === 'roost' && pool.hp < D.hp && time.now - hurtAt > D.regenAfter) pool.hp = Math.min(D.hp, pool.hp + D.hp * D.regen * dt);
        if (time.now - hurtAt > D.poise.rest) poise = Math.max(0, poise - D.poise.ease * dt);
      }
      flash = Math.max(0, flash - dt / 0.22);
    },
    // On the wing the eye is told where it is, and leans a little to keep it in the picture: more
    // while a blow of its own is on the way. Controls is asked first and names whichever one of
    // its many bodies was last struck; the animal is one, and it is the whole of it that is kept.
    aim(opts) {
      if (mind.mode !== 'engage' || player.form !== 'bird' || V.dist(m.pos, player.middle()) > 420) return;
      if (opts.foe && !parts.some((p) => V.dist(combat.middle(p.c), opts.foe.pos) < 0.5)) return;
      const coming = time.now <= due || (m.act?.name === 'swoop' && (m.act.phase === 'stoop' || m.act.phase === 'dive'));
      opts.foe = { pos: [...m.pos], phase: coming ? 'stoop' : 'fight' };
    },
    after() {
      const fighting = mind.mode === 'engage' && m.arrived;
      const seen = pool.alive && (fighting || (pool.hp < D.hp && V.dist(m.pos, player.middle()) < 700)) && !doubled();
      if (bar.el.hidden !== !seen) bar.el.hidden = !seen;
      if (seen) bar.set(pool.hp / D.hp, m.exposed ? `${D.name}  ·  down` : D.name);
    },
    view(picture, alpha) {
      picture.dragon = hidden || mind.mode === 'gone' ? null : shown(picture.playing === false ? 1 : alpha);
    },
    check: {
      DRAGON: D, lair, beat, mind, stats,
      get mode() { return mind.mode; },
      get hp() { return pool.hp; },
      set hp(v) { pool.hp = clamp(v, 1, D.hp); },
      get alive() { return pool.alive; },
      get poise() { return poise / poiseFull; },
      get parts() { return parts.map((p) => ({ id: p.c.id, group: p.group, at: [p.at[0], p.at[1] + p.r, p.at[2]], r: p.r })); },
      get mouth() { return { pos: [...mouth.pos], dir: [...mouth.dir] }; },
      /** Every cry of its own asked for lately: which, at what tick, how far from the ear, how long. */
      get cries() { return cries.map((c) => ({ ...c })); },
      /** What it is and what it is doing, in one read. */
      get state() {
        const g = terrain.height(m.pos[0], m.pos[2]);
        return {
          mode: mind.mode, act: m.act?.name ?? null, phase: m.act?.phase ?? null, clip: m.clip, time: m.time, pos: [...m.pos], yaw: m.yaw, pitch: m.pitch,
          speed: m.speed, hp: pool.hp, alive: pool.alive, exposed: m.exposed, enraged: m.enraged, arrived: m.arrived, attack: m.attack?.kind ?? null,
          breathing: !!breath && breath.ended < 0, over: m.pos[1] - Math.max(g, 0), soles: m.pos[1] - D.stand, ground: g, tick: time.ticks,
          lay: m.lay, roll: m.roll,
        };
      },
      /** As the rules have it posed this tick, how it sits on the ground about it (dragonGround). */
      get onGround() { return dragonGround(rules, now, (x, z) => Math.max(terrain.height(x, z), 0)); },
      /** A scene: the dragon put somewhere at once, in the fight, doing what is named. */
      place({ x, y, z, yaw = 0 }, act = 'circle') {
        if (!pool.alive) reborn();
        Object.assign(m, { pos: [x, y, z], vel: [0, 0, 0], yaw, pitch: 0, roll: 0, speed: 0, yawRate: 0 });
        mind.play('hover', 0);
        peaceUntil = 0;
        const done = mind.force(act);
        was = null;
        now = snap();
        embody(now);
        return done;
      },
      force: (/** @type {string} */ name) => mind.force(name),
      call, reborn,
      hide(on = true) { hidden = !!on; },
    },
    dispose() { for (const p of parts) combat.remove(p.c); },
  };
}
