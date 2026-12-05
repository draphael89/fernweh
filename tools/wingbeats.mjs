// Deterministic checks of tap response, windward lift and the handoff into a gallop.
// node --test tools/wingbeats.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { createInput } from '../src/core/input.js';
import { STEP } from '../src/core/loop.js';
import { createFlight } from '../src/sim/flight.js';
import { createTraveller } from '../src/sim/traveller.js';
import { BREEZE, ridgeLiftAt, stillAir, windAt } from '../src/world/gust.js';

const land = { heightAt: () => 20, surfaceAt: () => 20, infoAt: () => ({ temp: 0.6, moist: 0.5 }) };
const glide = { x: 0, y: 0, flap: false, dive: false };

test('click and Space edges survive between frames, without turning a hoof-mode click into a jump', (t) => {
  const window = new EventTarget(), canvas = new EventTarget();
  const add = globalThis.addEventListener, page = globalThis.document;
  globalThis.addEventListener = window.addEventListener.bind(window);
  // A key asks the page whether the title is up (its buttons keep Tab, Enter and Space). Here there
  // is no page, so no title.
  globalThis.document = { querySelector: () => null };
  t.after(() => {
    if (add) globalThis.addEventListener = add;
    else delete globalThis.addEventListener;
    if (page) globalThis.document = page;
    else delete globalThis.document;
  });
  const input = createInput(canvas);
  const click = () => {
    canvas.dispatchEvent(Object.assign(new Event('mousedown'), { button: 0 }));
    window.dispatchEvent(Object.assign(new Event('mouseup'), { button: 0 }));
  };
  click();
  assert.equal(input.sample(STEP).flap, true);
  assert.equal(input.sample(STEP).flap, false);
  click();
  const onHooves = input.sample(STEP, { freeLook: true });
  assert.equal(onHooves.jump, false);
  assert.equal(onHooves.flap, false);
  window.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Space' }));
  window.dispatchEvent(Object.assign(new Event('keyup'), { code: 'Space' }));
  assert.equal(input.sample(STEP).flap, true);
  click();
  window.dispatchEvent(new Event('blur'));
  assert.equal(input.sample(STEP).flap, false);
});

test('a short press at any idle phase completes one stroke, with sound on its downstroke', () => {
  for (const ticks of [1, 8, 12, 30]) {
    for (let phase = 0; phase < 120; phase++) {
      const flight = createFlight(land);
      flight.place({ x: 0, y: 300, z: 0, yaw: 0, speed: 43 });
      flight.state.flapPhase = phase * Math.PI / 60;
      let beats = 0;
      for (let tick = 0; tick < 120; tick++) {
        flight.update(STEP, { ...glide, flap: tick < ticks }, [], tick * STEP);
        for (const [name] of flight.drain()) {
          if (name !== 'flap') continue;
          beats++;
          assert.ok((tick + 1) * STEP <= 0.12, 'immediate response');
          const cycle = (flight.state.flapPhase / (2 * Math.PI) + 1.12) % 1;
          assert.ok(cycle >= 0.17 && cycle < 0.22, 'loaded downstroke');
        }
      }
      assert.equal(beats, 1);
    }
  }
});

test('a second tap queues the next stroke, diving interrupts it, and holding still sprints', () => {
  function fly(command, seconds) {
    const flight = createFlight(land);
    flight.place({ x: 0, y: 300, z: 0, yaw: 0, speed: 43 });
    const beats = [];
    for (let tick = 0; tick < seconds / STEP; tick++) {
      flight.update(STEP, { ...glide, ...command(tick) }, [], tick * STEP);
      if (flight.drain().some(([name]) => name === 'flap')) beats.push(tick);
    }
    return { beats, speed: flight.state.speed };
  }
  assert.equal(fly(tick => ({ flap: tick === 0 || tick === 20 }), 1.1).beats.length, 2);
  assert.equal(fly(tick => ({ flap: tick === 0, dive: tick > 0 }), 0.5).beats.length, 0);
  assert.ok(fly(() => ({ flap: true }), 3).speed >= 90);
});

test('windward lift falls away in the lee and in still air', () => {
  const slope = (x, z) => 0.55 * (BREEZE[0] * x + BREEZE[1] * z);
  const lift = (ground) => ridgeLiftAt(0, 70, 0, ground, windAt(0, 70, 0, 0, ground));
  assert.ok(lift(slope) > 3);
  assert.equal(lift((x, z) => -slope(x, z)), 0);
  try {
    stillAir(true);
    assert.equal(lift(slope), 0);
  } finally {
    stillAir(false);
  }
});

test('the approach precedes surface contact, cadence continues, and running takeoff responds on press', () => {
  const flight = createFlight(land);
  flight.place({ x: 0, y: 31, z: 0, yaw: 0, speed: 48 });
  const traveller = createTraveller({ land, flight, camera: { blend() {}, snap() {} }, effects: { emit() {} }, seed: 0 });
  const run = { ...glide, y: 1, run: true };
  const events = [];
  for (let i = 0; i < 360; i++) {
    traveller.update(STEP, { ...run, transform: i === 0 }, { simTime: i * STEP });
    for (const [name, data] of traveller.drain()) events.push({ name, data, tick: i });
  }
  const approach = events.find(e => e.name === 'approach');
  const contact = events.find(e => e.name === 'transform');
  const hoof = events.find(e => e.name === 'hoof');
  assert.ok(approach && contact && hoof);
  assert.ok(Math.abs((contact.tick - approach.tick + 1) * STEP - approach.data.duration) <= STEP);
  assert.equal(contact.data.surface, 'grass');
  assert.ok(contact.data.speed > 12 && hoof.tick > contact.tick && (hoof.tick - contact.tick) * STEP < 0.22);
  traveller.update(STEP, { ...run, transform: true });
  assert.equal(traveller.form, 'bird');
  assert.ok(traveller.body().speed > 33);
  assert.ok(traveller.figure(1).launching);
  for (let i = 0; i < 24; i++) traveller.update(STEP, glide);
  assert.equal(traveller.figure(1), null);
});
