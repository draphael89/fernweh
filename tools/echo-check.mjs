import assert from 'node:assert/strict';
import { createEcholocation } from '../src/sim/echolocation.js';

const sonar = createEcholocation(), events = [];
const body = { form: 'dolphin', pos: [0, -90, 0], x: 0, y: -90, z: 0, yaw: 0, pitch: 0, agl: 300 };
const arch = { id: 'arch', kind: 'reefArch', x: 0, y: -90, z: 40 };
const vents = { id: 'vents', kind: 'ventField', x: 0, y: -90, z: -120 };
const sites = [arch, vents], charted = {};
const tick = (dt, key = false) => sonar.update(dt, key, body, sites, [1, 0, 0], (name, data) => events.push({ name, data }), charted);
function click() {
  events.length = 0;
  tick(1/120, true);
  assert.deepEqual(events.map(e => e.name), ['click']);
}
function listen() {
  for (let i = 0; i < 560; i++) tick(1/120);
  return events.find(e => e.name === 'echo')?.data;
}

click();
const first = listen();
assert.deepEqual(first.target, arch);
assert.match(first.text, /40 m south.*behind you/);
click();
assert.deepEqual(listen().target, vents, 'turning the nose can pick out a farther uncharted contact');

charted.arch = { name: 'Liodra Gate' };
body.yaw = Math.PI;
click();
const known = listen();
assert.deepEqual(known.target, arch, 'a charted site can be sounded deliberately');
assert.match(known.text, /^Liodra Gate/);
body.yaw = 0;
click();
const emitted = { ...vents };
vents.x = 35;
assert.deepEqual(listen().target, emitted, 'a moving target leaves a fix where it answered');

sites.splice(0, sites.length,
  { ...arch, x: 60, y: -40, z: 0 }, { ...vents, x: 60, y: -145, z: 0 });
body.yaw = Math.PI / 2;
body.pitch = -.68;
click();
assert.equal(listen().target.id, 'vents');
body.pitch = .68;
click();
assert.equal(listen().target.id, 'arch', 'two features on the same compass bearing separate by pitch');

sites.length = 0;
body.agl = 34;
click();
body.y -= 50;
const floor = listen();
assert.match(floor.text, /34 m below your click/);
assert.ok(!('target' in floor), 'a floor return does not create a chart pin');
body.agl = 300;
click();
assert.equal(listen(), undefined, 'deep open water gives an outbound click and no invented fix');
click();
assert.equal(listen(), undefined, 'the next sounding works after a silent interval');
console.log('Sounded an uncharted pair, charted feature, moving target, two depths, floor and open water.');
