// Deterministic boundary cases. The browser run covers the actual traveller,
// inputs, terrain, camera, HUD and save/reload together.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHollow } from '../src/sim/hollow.js';
import { createCrossing } from '../src/sim/crossing.js';
import { gathered, WHOLE } from '../src/world/constellations.js';
import { pod } from '../src/world/pod.js';

const dt = 1 / 120;
const bird = () => ({ form: 'bird', pos: [0, 61, 0], x: 0, y: 61, z: 0, speed: 47, pitch: 0, yaw: 0 });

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
    const rolled = edge && !passes.has(h.cycle) && !(missFirst && !h.cycle);
    if (rolled) passes.add(h.cycle);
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

function passage() {
  const events = [];
  const sim = createCrossing({
    seed: 42, persist: false, emit: (name, data) => events.push([name, data]),
    land: { surfaceAt: () => 0, heightAt: () => -500 },
    wonders: {
      departure: { yaw: 0 }, list: [{ id: 'home-arch', name: 'Arch', pos: [0, 0, 0] }],
      whale: { pos: [1600, 200, 3700] },
    },
    stones: [{ id: 'test', x: 0, z: 0 }],
  });
  const c = sim.state;
  const tick = (b, n, input = {}) => {
    for (let i = 0; i < n; i++) sim.update(dt, b, { quiet: true, ...input });
  };
  return { c, sim, events, tick };
}

test('diving breaks pursuit, and a failed fight wakes on a safe approach exactly once', () => {
  const { c, sim, tick } = passage();
  const b = bird();
  tick(b, 1);
  assert(c.fight);
  tick({ ...b, form: 'dolphin', depth: 45 }, 2);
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

test('the stone needs a stop in reach, silence, then a real escape. Holding, waiting or fleeing too soon fails', () => {
  for (const mode of ['ride', 'hold', 'linger', 'run']) {
    const { c, tick } = passage();
    c.done.gate = true;
    const b = { ...bird(), speed: 0, form: 'human', singing: true };
    tick({ ...b, x: 28 }, 270);
    tick({ ...b, speed: -2 }, 270);
    assert.equal(c.listen, 0);
    tick(b, 242);
    assert(c.watch);
    b.singing = mode === 'hold';
    if (mode === 'run') b.speed = 12;
    for (let i = 0; i < 1640 && !c.retry && !c.done.stone; i++) {
      if (mode === 'ride' && c.escape) b.x += 17 * dt;
      tick(b, 1);
    }
    assert.equal(c.done.stone, mode === 'ride');
    if (!c.done.stone) assert.equal(c.retry.what, 'stone');
  }
});

test('the reef and the abyss both answer. A single held sound, a shallow bay or leaving the water cannot finish it', () => {
  for (const mode of ['reef', 'deep', 'hold', 'bay', 'surface']) {
    const { c, tick } = passage();
    c.done.gate = true;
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
