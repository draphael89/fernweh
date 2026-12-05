// Exercise the contested gaze against a flat deep basin at two simulation rates.
import assert from 'node:assert/strict';
import { V } from '../src/core/math.js';
import { createAbyssalEye } from '../src/sim/abyssal-eye.js';
import { nearbyAbyssalTerritories, mantleContact, swimmerMantleContact } from '../src/world/abyssal-eye.js';

function approach(rate, { blocked = false, ready = true, interrupt = false, interruptTurn = false, turn = false } = {}) {
  const land = { heightAt: () => -560, soundSeabed: () => (blocked ? { kind: 'rockFace' } : null) };
  const animal = createAbyssalEye(42, land),
    events = [];
  let z = -245,
    foldStart,
    priorPath = [],
    reversed = 0;
  for (let i = 1; i <= rate * 8; i++) {
    const time = i / rate;
    const replay = animal.retrace(time);
    if (replay) {
      assert.ok(replay[2] >= z - 1e-4, 'recorded course retraces towards the reef');
      assert.ok(
        priorPath.some((p) => V.dist(p, replay) < 0.5),
        'the fold must remain on the swum path',
      );
      reversed += replay[2] - z;
      z = replay[2];
    } else z += (turn && events.includes('watch') ? 11 : -11) / rate;
    const pos = [-68 + 0.5 * Math.sin(z * 0.14), -285, z];
    const looking = turn && events.includes('watch') ? [0, 0, 1] : [0, 0, -1];
    const body = { form: 'dolphin', pos, x: pos[0], y: pos[1], z, pitch: 0, yaw: looking[2] > 0 ? Math.PI : 0 };
    animal.step(1 / rate, body, { pos, forward: looking }, time, ready, (action) => {
      events.push(action);
      if (action === 'fold') foldStart = time;
    });
    if (!foldStart) priorPath.push([...pos]);
    const visibleTurn = animal.view?.turnBend > .16 && animal.view.shut < .58 && animal.view.gaze === 0;
    if ((interrupt && events.includes('watch') || interruptTurn && visibleTurn) && !events.includes('break')) {
      assert.equal(
        animal.blink((action) => events.push(action)),
        true,
      );
      assert.equal(
        animal.blink(() => {}),
        false,
        'held call cannot reset immunity',
      );
    }
  }
  return { events, reversed, foldStart, view: animal.view };
}
for (const rate of [60, 120]) {
  const { events, reversed, foldStart } = approach(rate);
  assert.deepEqual(events, ['stir', 'sighting', 'watch', 'fold']);
  assert.ok(reversed > 22 && reversed < 42, 'the enemy takes real ground');
  assert.ok(foldStart > 3.9 && foldStart < 4.6, 'the mantle unfolds before a held gaze can take the swimmer');
  const blink = approach(rate, { interrupt: true });
  assert.ok(blink.events.includes('break') && !blink.events.includes('fold'));
  const startled = approach(rate, { interruptTurn: true });
  assert.deepEqual(startled.events.slice(0, 2), ['stir', 'break'], 'a sounding closes the turning eye before a gaze begins');
  assert.ok(!startled.events.includes('fold'));
  assert.ok(!approach(rate, { turn: true }).events.includes('fold'));
  for (const options of [{ blocked: true }, { ready: false }])
    assert.deepEqual(approach(rate, options).events, []);
}
const land = { heightAt: () => -600 };
assert.equal(nearbyAbyssalTerritories(42, { x: -68, y: -90, z: -313 }, land).length, 0);
const [choir] = nearbyAbyssalTerritories(42, { x: -112, y: -373, z: -508 }, land);
assert.ok(choir.choir);
const pod = { center: [0, 0, 0], yaw: 0, scale: 1, kin: [] };
assert.ok(mantleContact(pod, 0, 1.6, -8).depth > 2);
assert.equal(mantleContact(pod, 27, 0, -8), null);
console.log(
  'Oculus gaze, physical rewind, evasive turn, sonar interruption, occlusion, streaming gate and choir passed at 60/120 Hz.',
);

const overlap = nearbyAbyssalTerritories(42, { x: -89, y: -351, z: -402 }, land);
assert.deepEqual(
  new Set(overlap.map((site) => site.id)),
  new Set(['oculus-home', 'oculus-choir']),
  'both territories must already be visible where attention changes over',
);
const encounter = createAbyssalEye(42, { ...land, soundSeabed: () => null });
const pos = [-112, -373, -467],
  listener = { form: 'dolphin', pos, x: pos[0], y: pos[1], z: pos[2], pitch: 0, yaw: 0 };
let firstLead,
  successor,
  shut = false,
  passedWatch = false;
for (let i = 0; i < 300; i++) {
  encounter.step(1 / 60, listener, { pos, forward: [0, 0, -1] }, i / 60, true, (event) => {
    if (event === 'watch') passedWatch = true;
  });
  const pose = encounter.view;
  if (passedWatch && firstLead === undefined) {
    firstLead = pose.lead;
    assert.equal(
      encounter.blink(() => {}),
      true,
    );
  } else if (firstLead !== undefined && pose.lead !== firstLead) {
    shut ||= pose.kin.some((animal) => animal.shut > 0.95);
    if (pose.gaze > 0.12) {
      successor = pose.lead;
      break;
    }
  }
}
assert.ok(shut && successor !== undefined, 'one opaque lid meets while another creature takes up the gaze');
for (const pitch of [-0.8, 0.8]) {
  const body = { ...pod, pitch, yaw: 1.3 };
  const z = 5 * Math.cos(pitch) - Math.sin(pitch),
    y = Math.cos(pitch) + 5 * Math.sin(pitch);
  assert.ok(
    mantleContact(body, Math.sin(body.yaw) * z, y, Math.cos(body.yaw) * z),
    'the tilted cornea stays solid',
  );
}
console.log(
  'A choir hands the gaze to an open sister, both basins are visible in the overlap, and the pitched eye stays solid.',
);

const approaching=[0,1,10];
assert.equal(mantleContact(pod,...approaching),null);
assert.ok(swimmerMantleContact(pod,approaching,[0,0,-1])?.depth>.2,
  'the nose touches the cornea before the dolphin body does');
