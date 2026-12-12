// Deterministic boundary cases. The browser run covers the actual traveller,
// inputs, terrain, camera, HUD and save/reload together.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createHollow } from '../src/sim/hollow.js';
import { createHart, freshHero, groundMagic, tickHero, wound } from '../src/sim/hart.js';
import { createBell } from '../src/sim/bell.js';
import { createWyrm } from '../src/sim/wyrm.js';
import { redMountain } from '../src/world/provinces.js';
import { mountainRig } from '../src/render/dragon-pose.js';
import { createRun, parting, followMare } from '../src/sim/herd.js';
import { valleys } from '../src/sim/valleys.js';
import { createCrossing } from '../src/sim/crossing.js';
import { createDefence } from '../src/sim/defence.js';
import { Life } from '../src/life/sim.js';
import { gathered, WHOLE, fillsBreath, windDelay } from '../src/world/constellations.js';
import { blessings } from '../src/sim/groves.js';
import { parseHero, MAX_BONES } from '../src/render/hero-mesh.js';
import { pod } from '../src/world/pod.js';

const dt = 1 / 120;
const bird = () => ({ form: 'bird', pos: [0, 61, 0], x: 0, y: 61, z: 0, speed: 47, pitch: 0, yaw: 0 });

test('the Blender clips hit at the teeth, advancing jet and tail wave once per pass', () => {
  const site = redMountain(42), [x, h, z] = site.pos;
  const rig = mountainRig(parseHero(readFileSync(new URL('../assets/dragon.hero', import.meta.url)).buffer).header);
  for (const r of [18, 37, 60, 80]) {
    const hero = freshHero(), blows = [];
    hero.health = 12;
    const a = site.spot.heading, b = { x: x - r * Math.sin(a), y: h + 1.28, z: z + r * Math.cos(a) };
    b.pos = [b.x, b.y, b.z];
    let cue = -1, tick = 0;
    const { state: foe, advance } = createWyrm({ site, rig, hero, ground: () => h, emit(type) {
      if (type !== 'hurt') return;
      const delay = (tick - cue) * dt;
      assert(cue >= 0 && delay > .29 && delay < .45, [r, foe.phase, delay].join(' '));
      if (foe.phase === 'jaws') assert(Math.hypot(...foe.star.map((v, i) => v - b.pos[i])) < 5.1);
      blows.push(foe.phase);
      cue = -1;
    } });
    foe.damage(9, true, false);
    assert.equal(foe.hearts, 18);
    foe.damage(3, false, true);
    for (; tick < 120 * 38 && foe.hearts; tick++) {
      const warned = foe.window;
      tickHero(hero, dt);
      advance(dt, b);
      if (!warned && foe.window) cue = tick;
      if (foe.phase === 'open' && foe.time > .8) foe.damage(20, false, true);
    }
    assert.deepEqual(blows, ['flame', 'tail', 'flame', 'jaws', 'tail', 'flame']);
    assert.equal(foe.phase, 'loose');
  }
});

function fly({ elder = false, speed = 47, shoot = true, roll = 0.28, slip = 0, silence = true,
  answer = true, surface = () => 0, hold = false, late = false, missFirst = false } = {}) {
  const events = [], passes = new Set(), b = bird();
  b.speed = speed;
  const sim = createHollow({ body: b, elder, surface, emit: name => events.push(name) });
  const h = sim.state;
  for (let i = 0; i < 120 * 96 && !h.result; i++) {
    b.pos[2] = b.z -= speed * dt;
    if (h.phase === 'rush') b.pos[0] = b.x += slip * dt;
    const edge = late ? h.phase === 'pass' && h.time < dt : h.phase === 'rush' && h.impact - h.time <= roll;
    const pass = 2 * h.cycle + Number(h.follow);
    const rolled = edge && !passes.has(pass) && !(missFirst && !h.cycle);
    if (rolled) passes.add(pass);
    const press = hold ? !i : (shoot && h.ready && h.aimed && h.time > 0.58)
      || (!silence && h.phase === 'hush' && h.time > 1.1)
      || (answer && h.phase === 'echo' && h.time > 0.55);
    sim.advance(dt, b, press, rolled, hold || press);
    assert(h.pos.every(Number.isFinite));
    assert(h.feathers >= 0 && h.feathers <= 3);
  }
  return { h, events };
}

test('three clean hits take an idle bird, holding call does not attack repeatedly', () => {
  for (const hold of [false, true]) {
    const { h, events } = fly({ shoot: false, roll: -1, hold });
    assert.equal(h.result, 'taken');
    assert.equal(h.hearts, h.life);
    assert.equal(events.filter(e => e === 'wound').length, 3);
    assert.equal(events.filter(e => e === 'strike').length, Number(hold));
  }
});

test('an early or late roll takes damage, a roll inside the window turns the blow', () => {
  const early = fly({ roll: 0.79 }), late = fly({ late: true }), timely = fly({ roll: 0.49 });
  for (const { h, events } of [early, late]) {
    assert.equal(h.feathers, 1);
    assert(!events.includes('reflect'));
  }
  assert.equal(timely.h.result, 'won');
  assert.equal(timely.h.feathers, 3);
  assert.equal(timely.events.filter(e => e === 'reflect').length, 1);
  assert.equal(timely.events.filter(e => e === 'strike').length, 2);
});

test('a committed dive can miss, and enough speed empowers a call without a counter', () => {
  const aside = fly({ roll: -1, slip: 18 });
  assert.equal(aside.h.result, 'won');
  assert.equal(aside.h.feathers, 3);
  assert(aside.events.includes('evade') && !aside.events.includes('reflect'));
  assert.equal(fly({ speed: 84, roll: -1 }).h.feathers, 2);
});

test('a ridge between heart and bird blocks the shot', () => {
  const b = bird();
  const sim = createHollow({ body: b, elder: false, surface: (_, z) => z < -18 && z > -50 ? 140 : 0, emit: () => {} });
  for (let i = 0; i < 540; i++) sim.advance(dt, b, i === 460, false);
  assert(sim.state.ready && !sim.state.aimed);
  assert.equal(sim.state.hearts, 3);
});

test('the elder uses both attacks and the two notes. An answer can restore one feather', () => {
  const clean = fly({ elder: true, missFirst: true });
  assert.equal(clean.h.result, 'won');
  assert(clean.h.heard && clean.h.returned);
  assert.equal(clean.h.feathers, 3);
  assert.equal(clean.events.filter(e => e === 'watch').length, 1);
  assert.equal(clean.events.filter(e => e === 'wound').length, 1);
  for (const choice of [{ silence: false }, { answer: false }]) {
    const { h, events } = fly({ elder: true, ...choice });
    assert(h.heard && !h.returned);
    assert.equal(events.filter(e => e === 'wound').length, 1);
    assert.equal(h.result, 'won');
  }
  assert.equal(fly({ elder: true, roll: -1 }).h.result, 'taken');
});

function passage(floor = 0, defence) {
  const events = [];
  const sim = createCrossing({
    seed: 42, persist: false, defence, emit: (name, data) => events.push([name, data]),
    land: { surfaceAt: () => 0, heightAt: () => floor, query: points => points.map(() => ({ h: floor })) },
    wonders: {
      departure: { yaw: 0 }, list: [
        { id: 'home-arch', name: 'Arch', pos: [0, 0, 0] },
        { id: 'home-isles', kind: 'isles', pos: [0, 750, 5300] },
        { id: 'home-spire', kind: 'spire', pos: [-3000, 750, 2900] },
      ],
      whale: { pos: [1600, 200, 3700] },
    },
    stones: [{ id: 'sjourney', x: 0, z: 0 }],
  });
  const c = sim.state;
  const tick = (b, n, input = {}) => {
    for (let i = 0; i < n; i++) sim.update(dt, b, { quiet: true, ...input });
  };
  return { c, sim, events, tick };
}

test('a flooded island and steep spire still have a dry ride and space to dodge at the Bell', () => {
  const floor = (x, z) => {
    if (Math.hypot(x, z) < 1150) return -92;
    if (Math.hypot(x - 6000, z) < 610) return 1100 + x - 6000;
    return 8 + Math.sin(z / 300);
  };
  const land = { query: points => points.map(([x, z]) => ({ h: floor(x, z) })) };
  const islands = { pos: [0, 850, 0] }, spire = { pos: [6000, 1100, 0] };
  const path = { x: 0, z: 8200, den: [0, 8168], stone: { x: 0, z: 7960 } };
  const { road, meadow, eyrie } = valleys(7, land, path, islands, spire);
  assert(road.length > 1000 && meadow.spot.h > 2);
  for (let s = 0; s < road.length; s += 4) {
    const p = road.at(s);
    assert(floor(p.x, p.z) > 2);
  }
  const { x, z, heading } = eyrie.spot;
  assert(Math.hypot(x - 6000, z) > 610);
  for (const offset of [-6, 0, 6]) {
    const foot = floor(x + Math.cos(heading) * offset, z + Math.sin(heading) * offset);
    assert(Math.abs(eyrie.pos[1] - foot) < 6);
  }
});

function nightHunt() {
  const land = { biome: () => 'meadow', height: () => 8, forest: () => 0, slope: () => 0 };
  const life = new Life({ land });
  const b = { ...bird(), x: 0, z: 320, y: 9, pos: [0,9,320], speed: 0, yaw: 0, heading: 0, form: 'human' };
  life.time = 8;
  life.light = 0;
  life.setPlayer(b);
  const g = life.group('wolf', 0, 310);
  for (let i = 0; i < 3; i++) {
    const a = life.spawn('wolf', 2 * i, 310 - 2 * i, { group: g, hunger: .8 });
    a.heading = Math.PI;
  }
  g.alive = 3;
  const deer = life.spawn('deer', 0, 316);
  life.rebuild();
  life.chooseQuarry(g.members[0]);
  assert.equal(g.hunt.id, 0);
  const blows = [];
  const defence = createDefence(life, land.height, (event, data) => blows.push([event, data]));
  const { sim, tick, c } = passage(8, defence);
  c.done.hart = c.done.stone = c.done.gate = true;
  c.form = 'human';
  life.on(e => {
    if (e.type === 'caught') sim.survive(b, false, e.who[0]);
  });
  tick(b, 1);
  const strike = () => { tick(b, 4, { sing: true }); tick(b, 1); };
  return { c, tick, life, g, b, deer, defence, strike, blows };
}

test('a strike drives off one hunting wolf. A wolf pursuing a deer is left alone', () => {
  const { c, life, g, deer, strike, blows } = nightHunt();
  assert.equal(c.predator.sp, 'wolf');
  strike();
  assert(c.hero.shot.hit && !c.hero.shot.blocked);
  assert.equal(blows[0][0], 'repel');
  assert.equal(g.members[0].state, 'driven');
  assert.equal(g.hunt.id, 0);
  assert(g.members.slice(1).every(a => a.state !== 'driven'));
  assert(deer.alive && deer.health === 1);
  g.hunt.id = deer.id;
  tickHero(c.hero, 2);
  strike();
  assert(!c.hero.shot.hit);
  assert.equal(g.hunt.id, deer.id);
  assert.equal(life.tally.kills, 0);
});

test('an actual wolf bite can be rolled and answered even after the pack drops its quarry', () => {
  const { c, life, g, strike, blows } = nightHunt();
  c.hero.roll = .23;
  life.strike(g.members[0], life.player);
  assert(c.hero.counter && c.hero.health === 3 && !g.hunt);
  strike();
  assert(c.hero.shot.riposte && c.hero.shot.hit);
  assert.equal(blows[0][1].power, 3);
  assert(g.members.every(a => a.state === 'driven'));
  assert.equal(c.hero.last, 'Pack scattered');
  assert(g.rest > life.time);
});

test('a ridge blocks a targeted blow. Sunbreak scatters close hunters, including a charging bear behind the rider', () => {
  const { c, life, g, b, tick } = nightHunt();
  const wall = createDefence(life, () => 200, () => {});
  assert.equal(wall.target(b, c.hero), null);
  const bear = life.spawn('bear', 0, 330);
  life.setState(bear, 'charge');
  life.rebuild();
  c.form = 'horse';
  tick(b, 1, { spell: true });
  assert(g.members.every(a => a.state === 'driven'));
  assert(!g.hunt && bear.state === 'driven');
});

test('a stampede costs one heart, an ice-blue roll costs none, and only the last wound captures', () => {
  const { c, sim, events } = passage();
  const b = { ...bird(), form: 'human' };
  assert(sim.survive(b));
  assert(sim.survive(b));
  assert.equal(c.hero.health, 2);
  tickHero(c.hero, 2);
  c.hero.roll = .18;
  assert(sim.survive(b));
  assert(c.hero.counter && c.hero.health === 2);
  tickHero(c.hero, 2);
  assert(sim.survive(bird(), true));
  assert(c.hero.counter && c.hero.health === 2);
  tickHero(c.hero, 2);
  assert(sim.survive(b));
  tickHero(c.hero, 2);
  assert(!sim.survive(b));
  assert.equal(events.filter(([name]) => name === 'hurt').length, 3);
  assert.equal(events.filter(([name]) => name === 'reflect').length, 2);
});

test('Mirrorwind also works away from a Hollow and spends the same cooldown', () => {
  const { c, sim, tick } = passage();
  c.done.hart = c.done.stone = c.done.gate = true;
  c.form = 'bird';
  const b = bird();
  tick(b, 2, { spell: true });
  assert(c.veil > 1 && c.hero.spell > 8);
  assert(sim.survive(b, false));
  assert(!c.veil && c.hero.health === 3);
  tick(b, 190, { spell: true });
  assert(sim.survive(b, false));
  assert.equal(c.hero.health, 2);
});

test('landing breaks pursuit, and a failed fight wakes on a safe approach exactly once', () => {
  const { c, sim, tick } = passage();
  c.done.hart = c.done.stone = true;
  c.form = 'bird';
  const b = bird();
  tick(b, 1);
  assert(c.fight);
  tick({ ...b, landing: true }, 2);
  assert(!c.fight && !c.done.gate);
  b.pos[2] = b.z = 340;
  for (let i = 0; i < 4000 && !c.retry; i++) {
    b.pos[2] = b.z -= b.speed * dt;
    tick(b, 1);
  }
  assert.equal(c.retry.what, 'gate');
  const retry = sim.recover();
  assert(retry.z > 400 && retry.y >= 60);
  assert.equal(sim.recover(), null);
});

test('the stone waits for silence and a 42 m ride without taking a heart or triggering a retry', () => {
  const { c, tick, events } = passage();
  c.done.hart = true;
  c.form = 'horse';
  c.hero.health = 1;
  const b = { ...bird(), speed: 0, form: 'human', singing: true };
  tick({ ...b, x: 28 }, 270);
  tick({ ...b, speed: -2 }, 270);
  assert.equal(c.listen, 0);
  tick(b, 1200);
  assert(c.watch && !c.escape && !c.retry);
  b.singing = false;
  tick({ ...b, speed: 4 }, 720);
  assert(c.watch && !c.escape);
  tick({ ...b, x: 22 }, 1);
  assert(!c.watch && !c.listen && !c.retry && !c.done.stone);
  tick({ ...b, singing: true }, 250);
  tick(b, 2400);
  assert(c.escape && !c.retry && !c.done.stone);
  tick({ ...b, x: 21 }, 1);
  assert.equal(c.escape.progress, .5);
  assert.equal(c.hero.health, 1);
  tick({ ...b, x: 42 }, 1);
  assert(c.done.stone && !c.escape && !c.retry);
  assert.equal(events.filter(([name]) => name === 'taken').length, 0);
});

test('the reef and the abyss both answer. A single held sound, a shallow bay or leaving the water cannot finish it', () => {
  for (const mode of ['reef', 'deep', 'hold', 'bay', 'surface']) {
    const { c, tick } = passage();
    c.done.hart = c.done.stone = c.done.gate = c.done.home = true;
    c.form = 'dolphin';
    const b = { ...bird(), form: 'dolphin', depth: mode === 'deep' ? 124 : 14, x: ['deep', 'bay'].includes(mode) ? 360 : 10 };
    tick(b, 2, { sing: true });
    b.x += 85;
    if (mode === 'surface') b.surfacing = true;
    tick(b, 328, { sing: mode === 'hold' });
    tick(b, mode === 'hold' ? 199 : 1, { sing: true });
    assert.equal(c.done.deep, mode === 'reef' || mode === 'deep');
    if (mode === 'hold') assert.equal(c.retry.what, 'deep');
  }
});

test('the family outlasts the procession. A new place always lights one star', () => {
  const mother = { pos: [200, 240, 750], yaw: 1, pitch: 0 };
  const c = { done: { home: false } };
  assert.equal(pod(mother, c, 0).length, 1);
  c.done.home = true;
  assert.equal(pod(mother, c, 100).length, 2);
  c.run = { pos: [0, 140, 0], speed: 55, yaw: 0.2, time: 8 };
  assert.equal(pod(mother, c, 8, () => 0).length, 10);
  assert.deepEqual(WHOLE, [7, 14, 21]);
  for (let n = 0; n <= 78; n++) assert.equal(gathered(n).sets.reduce((s, v) => s + v.filled, 0), Math.min(21, n));
});

const person = () => ({ ...bird(), form: 'human', speed: 0, heading: 0, pos: [0, 1.4, 0], y: 0 });
const ground = () => 0;

test('a held strike or a buffered combo cannot spend the oath', () => {
  for (const spell of [false, true]) {
    const { c, tick, events } = passage();
    const b = { ...person(), x: 1500, z: 5720, pos: [1500, 1.4, 5720] };
    tick(b, 1);
    assert(c.hart.active);
    c.hart.damage(12, true);
    tick(b, 248, { sing: true });
    for (let i = 0; i < 5; i++) {
      tick(b, 18);
      tick(b, 2, { sing: true });
    }
    assert(!c.choice && !c.done.hart);
    tick(b, 50);
    assert(c.choice && !c.done.hart);
    tick(b, 1, { sing: !spell, spell });
    assert(c.done.hart && !c.choice && !c.hart);
    assert.equal(c.oath, spell ? 'thorn' : 'mercy');
    assert.equal(c.hero.max, spell ? 3 : 4);
    assert.equal(events.filter(([name]) => name === 'deed').length, 1);
  }
});

test('an early swim and a wildlife loss each wake the Keeper once on safe ground', () => {
  const { c, tick, sim } = passage(-6);
  const b = { ...person(), swimming: true };
  tick(b, 720);
  assert(!c.retry && c.offshore > 5);
  tick({ ...b, swimming: false }, 1);
  assert.equal(c.offshore, 0);
  tick(b, 840);
  if (!c.retry) tick(b, 1);
  assert.equal(c.retry.what, 'shore');
  tick(b, 1, { caught: true });
  assert.equal(sim.recover().form, 'human');
  tick(b, 20, { caught: true });
  assert(!c.retry);
  tick(b, 1);
  c.done.hart = c.done.stone = true;
  tick(b, 1, { caught: true });
  assert.equal(c.retry.what, 'wildlife');
  assert.deepEqual(sim.recover(), sim.checkpoint());
  tick(b, 24, { caught: true });
  assert(!c.retry);
});

test('each constellation confers its gift once, including a full journal carried into a new journey', () => {
  const c = { stars: 0, done: { gate: false }, hero: freshHero() };
  assert.equal(blessings(c, 21), null);
  assert.equal(c.stars, 0);
  c.done.gate = true;
  assert.equal(blessings(c, 6), null);
  assert(!fillsBreath(c));
  assert.equal(blessings(c, 7)[0], 'The Heron');
  assert(fillsBreath(c));
  assert.equal(windDelay(c), 6);
  assert.equal(blessings(c, 14)[0], 'The Horse');
  assert.equal(windDelay(c), 4);
  assert.equal(blessings(c, 21)[0], 'The Eye');
  for (const count of [21, 0, 19, 21, 82]) assert.equal(blessings(c, count), null);
  assert.equal(c.hero.max, 4);
  assert.equal(c.hero.health, 4);
  const restored = { stars: 0, done: c.done, hero: freshHero() };
  blessings(restored, 42);
  assert.equal(restored.hero.max, c.hero.max);
  assert.equal(windDelay(restored), 4);
  assert(fillsBreath(restored));
});

test('Starfall extends a charged strike only after its unlock and hits ground beyond a normal heavy', () => {
  const cast = (starfall, seconds) => {
    const hero = freshHero(), b = person();
    const c = { done: {}, form: 'human', hero, starfall, footing: (x, z) => z / 4 };
    for (let i = 0; i < seconds * 120; i++) groundMagic(dt, c, b, { sing: true }, () => {});
    groundMagic(dt, c, b, { sing: false }, () => {});
    return hero.shot;
  };
  for (const shot of [cast(false, 1), cast(true, .7)]) {
    assert(!shot.falling);
    assert.equal(shot.power, 2);
    assert.equal(shot.end[2], -27);
  }
  const comet = cast(true, 1);
  assert(comet.falling);
  assert.equal(comet.power, 3);
  assert.deepEqual(comet.end, [0, -13 + .18, -52]);
});

test('the new meshes have finite vertices, valid triangles and normalized weights on the right skeleton', () => {
  const read = name => parseHero(readFileSync(new URL(`../assets/${name}.hero`, import.meta.url)));
  for (const name of ['hart', 'bell', 'bird-mantle', 'horse-mantle', 'wizard-mantle']) {
    const { header: h, bytes, base } = read(name);
    assert(h.bones.length && h.bones.length <= MAX_BONES);
    if (name.endsWith('-mantle')) {
      // Blender may preserve a negative zero when exporting a mirrored joint.
      // Compare every name, index and coordinate, treating ±0 as identical.
      const rig = read(name.split('-')[0]).header.bones;
      assert.equal(h.bones.length, rig.length);
      for (const [i, bone] of h.bones.entries()) {
        assert.equal(bone.name, rig[i].name);
        assert.equal(bone.parent, rig[i].parent);
        for (const end of ['head', 'tail']) {
          assert.equal(bone[end].length, 3);
          assert(bone[end].every((n, j) => n === rig[i][end][j]), bone.name);
        }
      }
    }
    const at = attr => base + h.attributes[attr].offset;
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < h.vertices; i++) {
      let total = 0;
      for (let j = 0; j < 4; j++) {
        const w = bytes[at('weights') + 4 * i + j];
        if (w) assert(bytes[at('joints') + 4 * i + j] < h.bones.length);
        total += w;
      }
      assert.equal(total, 255, name);
      for (const attr of ['position', 'normal']) {
        for (let k = 0; k < 3; k++) assert(Number.isFinite(data.getFloat32(at(attr) + 12 * i + 4 * k, true)));
      }
    }
    assert(h.indices > 0 && h.indices % 3 === 0);
    for (let i = 0; i < h.indices; i++) assert(data.getUint32(base + h.index.offset + i * 4, true) < h.vertices);
  }
});

test('only one swing buffers, three taps finish hard, holding will not auto-repeat and hurt cancels a cast', () => {
  const c = passage().c, h = c.hero, b = person();
  const powers = [];
  const foe = { distance: 8, pos: [0, 0, -8], damage(p) { powers.push(p); } };
  const emit = () => {};
  function move(n, sing) {
    for (let i = 0; i < n; i++) {
      tickHero(h, dt);
      groundMagic(dt, c, b, { sing }, emit, foe);
    }
  }
  move(1, true);
  move(26, false);
  move(1, true); // within 0.145 s of recovery
  move(3, false);
  move(1, true);
  move(14, false);
  assert.deepEqual(powers, [1, 1]);
  move(30, false);
  move(1, true);
  move(12, false);
  assert.deepEqual(powers, [1, 1, 2]);
  move(450, true);
  assert.deepEqual(powers, [1, 1, 2, 2]);
  move(4, false);
  move(85, true);
  wound(h, b, emit);
  move(95, false);
  assert.equal(powers.length, 4);
  assert.equal(h.health, 2);
});

test('the first oath has a cost. Mercy protects longer, Thorns strikes twice as hard. An unearned spell cannot fire', () => {
  for (const oath of [null, 'mercy', 'thorn']) {
    const { c } = passage();
    c.done.hart = !!oath;
    c.oath = oath;
    const blows = [], target = { distance: 10, damage: p => blows.push(p) };
    for (let i = 0; i < 200; i++) {
      tickHero(c.hero, dt);
      groundMagic(dt, c, person(), { spell: true }, () => {}, target);
      if (i === 85) assert.equal(!!c.hero.safe, oath === 'mercy');
    }
    assert.deepEqual(blows, oath === 'mercy' ? [2] : oath ? [4] : []);
  }
});

test('an opening charge locks its line. Early dodge takes a heart, a last-second dodge opens the crown', () => {
  for (const early of [true, false]) {
    const hero = freshHero(), b = person();
    const beast = createHart({ den: [0, -16], ground, emit: () => {}, hero });
    const a = beast.state;
    let rolled = false;
    for (let i = 0; i < 600 && !['recover', 'stagger'].includes(a.phase); i++) {
      tickHero(hero, dt);
      if (!rolled && (early ? a.phase === 'paw' : a.window)) {
        a.damage(3, false);
        assert.equal(a.hearts, a.life);
        hero.roll = 0;
        rolled = true;
      }
      beast.advance(dt, b, false);
    }
    assert(rolled);
    assert.equal(hero.health, early ? 2 : 3);
    assert.equal(a.phase, early ? 'recover' : 'stagger');
    assert.equal(!!hero.counter, !early);
    a.damage(3, false);
    assert.equal(a.hearts, a.life - 3);
    a.damage(3, false);
    assert.equal(a.phase, 'rear');
    assert(a.guarded);
  }
});

test('the Bell wards normal blows, punishes idling, and an interrupted breath prevents the next two waves', () => {
  for (const interrupt of [true, false, null]) {
    const hero = freshHero(), b = person();
    const bell = createBell({ site: { pos: [0, 0, -13], spot: { heading: 0 } }, ground, hero, emit: () => {} });
    const a = bell.state;
    bell.advance(dt, b, true);
    a.damage(4, true);
    assert.equal(a.hearts, a.life);
    let tried = false;
    for (let i = 0; i < 3200 && hero.health; i++) {
      tickHero(hero, dt);
      if (a.window && hero.roll > 0.78 && interrupt !== null) {
        if (a.tell === 'shock') { b.airborne = true; b.y = 1; }
        else hero.roll = 0;
      }
      bell.advance(dt, b, false);
      if (interrupt !== null && a.phase === 'draw' && !tried) {
        a.damage(interrupt ? 2 : 1, false);
        tried = true;
      }
      if (tried && (a.tolls >= 2 || a.phase === 'open')) break;
    }
    if (interrupt === null) { assert.equal(hero.health, 0); continue; }
    assert(tried);
    assert.equal(hero.health, 3);
    assert.equal(a.hearts, interrupt ? 17 : 18);
    assert.equal(a.tolls, interrupt ? 0 : 2);
  }
});

test('the mare can be lost by distance or a missed star, but a clean ride leaves a path of light', () => {
  for (const mode of ['leave', 'idle', 'save']) {
    const { c } = passage(), { road, meadow } = c.valleys, hero = c.hero;
    const b = { ...person(), ...meadow.spot, form: 'human' };
    const run = createRun({ road, ground, hero, emit: () => {} });
    const h = run.state;
    for (let i = 0; i < 6600 && !(h.won || h.lost); i++) {
      tickHero(hero, dt);
      if (mode !== 'leave') {
        const p = road.at(Math.max(0, h.along - 9));
        b.x = p.x;
        b.z = p.z;
      }
      const a = h.warning;
      if (a && !a.hit && mode === 'save') {
        if (a.kind === 'star') hero.burst = { age: 0, radius: 24 };
        else { b.airborne = true; b.y = 1; }
      }
      run.advance(dt, b, i === 0);
    }
    assert.equal(h.won, mode === 'save');
    assert.equal(h.lost, mode !== 'save');
    if (mode === 'idle') assert.equal(h.health, 0);
    if (mode === 'leave') assert.equal(h.away, 6);
    if (!h.won) continue;
    const p = parting(h, meadow.voice.pos);
    let sparks = 0;
    for (let i = 0; i < 780; i++) followMare(p, dt, ground, () => sparks++);
    assert(sparks > 10 && p.mare.y > 10 && p.trail.length === 0);
    assert.equal(p.mare.appear, 0);
  }
});
