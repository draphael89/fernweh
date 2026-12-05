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

const wall = { kind: 'rockFace', x: 0, y: -90, z: -22 };
const canyon = createEcholocation({ soundSeabed: () => wall });
body.y = -90;
body.pitch = body.yaw = 0;
sites.push(arch);
function targetAfterClick() {
  canyon.update(.01, true, body, sites, [1,0,0], () => {}, {});
  const target = canyon.pulse.target;
  for (let i = 0; i < 560; i++) canyon.update(1/120, false, body, sites, [1,0,0], () => {}, {});
  return target;
}
assert.equal(targetAfterClick().id, arch.id, 'the first landmark still answers behind the swimmer');
assert.equal(targetAfterClick().kind, wall.kind, 'aiming away from it resolves a nearer rock face');
body.yaw = Math.PI;
assert.equal(targetAfterClick().id, arch.id, 'turn back toward the formation to hear it again');
console.log('Sounded an uncharted pair, charted feature, moving target, two depths, floor and open water.');

// Sound the same ridge twice. The hollow crown and the opened eye occupy the
// same place and give different returns before the player learns its name.
for (const [turn, expected] of [[0, 'glassGarden'], [.8, 'abyssalEye'], [undefined, 'abyssalEye']]) {
  const beast = { id: 'oculus-home', visible: true, eyePosition: [0, -90, -21], turn };
  const click = createEcholocation();
  click.update(.01, true, { ...body, yaw: 0 }, [], [1,0,0], () => {}, {}, undefined, undefined, beast);
  assert.equal(click.pulse.target.kind, expected);
  assert.equal(click.pulse.target.id, beast.id);
}
for (const [light, expected] of [[0, 'veiledEye'], [1, 'abyssalEye']]) {
  const beast = { id: 'oculus-choir', choir: true, visible: true, eyePosition: [0,-90,-21],
    choirReveal: 1, kin: [{choirReveal:1},{choirReveal:light}] };
  const click = createEcholocation();
  click.update(.01, true, {...body,yaw:0}, [], [1,0,0], () => {}, {}, undefined, undefined, beast);
  assert.equal(click.pulse.target.kind, expected);
}

// The scattering layer follows the same seeded moving ranks as the renderer.
const { soundLanternSchool } = await import('../src/sim/shoal-echo.js');
const { nearbyLanternSchools, lanternCenter } = await import('../src/world/lantern-layer.js');
const bed = { heightAt: () => -530, soundSeabed: () => null };
const home = nearbyLanternSchools(42,-61,-250,bed,10)[0];
const school = lanternCenter(home,20,.5);
const listener = {x:school.x,y:school.y,z:school.z+23};
const beam=[0,0,-1];
const heard = soundLanternSchool(42,listener,beam,20,.5,bed,105);
assert.ok(heard?.kind==='lanternfish' && heard.taps.length>=3 && heard.taps[0]===0);
assert.ok(heard.taps.at(-1)>.05 && heard.taps.every((t,i,all)=>!i || t>=all[i-1]));
assert.equal(soundLanternSchool(42,listener,beam,20,.5,{...bed,soundSeabed:()=>wall},105),null);
console.log('Lanternfish return distinct rank arrivals and disappear behind intervening rock.');
