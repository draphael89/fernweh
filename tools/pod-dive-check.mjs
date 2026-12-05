// Follow a wild pod down on the standard controls. The small fixtures isolate
// the cases that are hard to find on demand, including rock between swimmers.
import assert from 'node:assert/strict';
import { Life, SIM_DT } from '../src/life/sim.js';
import { createEcholocation } from '../src/sim/echolocation.js';
import { seaObstacleAt } from '../src/world/sea-sites.js';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

function depthRange(bed, draft, observerDistance = 5) {
  const land = { biome: () => draft ? 'frost' : 'lagoon', height: () => bed, forest: () => 0, slope: () => 0 };
  const life = new Life({ land, iceDraft: () => draft, interactions: false });
  const c = life.spawn('dolphin', 0, 0);
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < 1000; i++) {
    life.setPlayer({ x:c.x, y:10, z:c.z + observerDistance, form:'bird', speed:0, heading:0 });
    life.step(SIM_DT);
    low = Math.min(low, c.y);
    high = Math.max(high, c.y);
    assert.ok(Math.abs(c.y - c.py) <= 5.51 * SIM_DT);
  }
  return { low, high };
}

const open = depthRange(-90, 0), shoal = depthRange(-6, 0), frozen = depthRange(-90, 1.4);
assert.ok(open.low < -12 && open.high > 0.25, 'a wild dolphin dives and returns to breathe');
assert.ok(shoal.low >= -5 && shoal.high > 0.25, 'local bathymetry limits a dive');
assert.ok(frozen.high < -2.4, 'a nearby floe caps the breathing arc');
assert.ok(depthRange(-90, 1.4, 120).high < -2.4 && depthRange(-90, 1.4, 300).high < -2.4, 'the pod stays below ice at observation distance');

function callTest({ distance = 20, depth = -12, ridge = false, hunger = 0.3, call = true } = {}) {
  const land = { biome: () => 'lagoon', height: () => -100, slope: () => 0, forest: () => 0 };
  const life = new Life({ land, seafloor: (x) => ridge && x > 6 && x < 14 ? 0 : -100 });
  const p = { form: 'dolphin', x: 0, y: depth, z: 0, speed: 11, heading: 0, swimming: true };
  const c = life.spawn('dolphin', distance, 0, { hunger });
  c.y = -12;
  life.setPlayer(p);
  life.rebuild();
  if (call) life.answerPodCall(p);
  return { life, c, p };
}

for (const options of [{ distance: 120 }, { depth: -90 }, { ridge: true }, { hunger: 0.85 }]) {
  assert.equal(callTest(options).c.company, undefined, 'the pod answered outside its range or through an obstacle');
}
{
  const { life, c, p } = callTest({ distance:-20, depth:-44, call:false });
  const bed = { heightAt: () => -50 };
  c.y = -44;
  life.reefAt = (x,y,z) => seaObstacleAt(life.seed,x,y,z,bed);
  assert.ok(life.reefAt(-11, -44, 0), 'the original arch has a solid left foot');
  life.answerPodCall(p);
  assert.equal(c.company, undefined, 'the call crossed a stone support');
  c.z = p.z = 32;
  life.rebuild();
  life.answerPodCall(p);
  assert.ok(c.company, 'the same call in open water should reach the pod');
}
{
  const { life, c } = callTest({ call:false });
  const serpent = life.spawn('serpent', c.x, c.z);
  c.y = -1;
  Object.assign(serpent, { state:'rise', stateT:4, target:c.id, y:-18 });
  life.rng = () => 0;
  life.serpent(serpent, SIM_DT);
  assert.ok(c.alive, 'a deep serpent cannot bite a surfacing dolphin overhead');
  serpent.y = -4;
  life.serpent(serpent, SIM_DT);
  assert.equal(c.alive, false, 'the serpent can reach the same animal once it rises');
}
{
  const { life, c, p } = callTest();
  assert.ok(c.company);
  for (let i = 0; i < 20; i++) life.step(SIM_DT);
  assert.equal(c.state, 'accompany');
  assert.equal(life.events.filter(e => e.type === 'podReply').length, 1);
  const leaving = c.company.until;
  life.answerPodCall(p);
  assert.equal(c.company.until, leaving, 'repeated clicks extended the visit');
  life.setPlayer({ ...p, form: 'bird', y: 12 });
  for (let i = 0; i < 12; i++) life.step(SIM_DT);
  assert.equal(c.company, null, 'the pod pursued a player that left the water');
}
{
  const { life, c, p } = callTest({ call:false });
  const caller = { ...p, pos:[p.x,p.y,p.z], yaw:0, pitch:0, agl:15 };
  const sounds = [], sonar = createEcholocation();
  function listen(name) {
    sounds.push(name);
    if (name === 'click') life.answerPodCall(caller);
  }
  for (let i = 0; i < 60; i++) sonar.update(1/120, i === 0, caller, [], [1,0,0], listen);
  assert.deepEqual(sounds, ['click', 'echo'], 'a pod call preserves the seafloor echo');
  assert.ok(c.company);
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?mode=title&seed=42&quality=1&paused=1&calm=1' });
    await waitFor('window.__fernweh?.ready', 'world');
    await evaluate(`(() => {
      const f = __fernweh, { living, land, traveller, clock } = f.debug;
      document.getElementById('sea').click();
      f.step(2);
      f.teleport({ x:0, y:33, z:0 });
      f.teleport({ x:-100, y:33, z:-800 });
      const group = living.life.creatures.find(c => c.sp === 'dolphin' && c.alive && !c.gone).group;
      const first = group.members.find(c => c.hunger < 0.5);
      land.update(first.x, first.z, clock.state().key, { all:true, immediate:true });
      let yaw = first.heading, best = -Infinity;
      for (let i = 0; i < 40; i++) {
        const a = first.heading + Math.PI * 2 * i / 40;
        let clearance = Infinity;
        for (let j = -1; j <= 16; j++) {
          clearance = Math.min(clearance, -land.heightAt(first.x + Math.sin(a)*j*17, first.z - Math.cos(a)*j*17));
        }
        const score = Math.min(clearance, 90) + 6*Math.cos(a - first.heading);
        if (score > best) { best = score; yaw = a; }
      }
      traveller.dive({ x:first.x - 9*Math.sin(yaw) + 1.5*Math.cos(yaw), y:Math.min(-7, first.y),
        z:first.z + 9*Math.cos(yaw) + 1.5*Math.sin(yaw), yaw, pitch:0, speed:12, quiet:true });
      f.tick(12);
      window.contacts = [];
      const emit = f.debug.audio.event;
      f.debug.audio.event = function(name, data) {
        if (name === 'podWhistle' || name === 'dolphinClick' || name === 'dolphinEcho') contacts.push({ name, ...data });
        return emit.call(this, name, data);
      };
      window.podFrame = () => {
        const p = traveller.body();
        return { y:p.y, members:group.members.filter(c => c.company && c.alive).map(c => ({
          id:c.id, y:c.y, range:Math.hypot(c.x-p.x,c.z-p.z,c.y-p.y),
          side:(c.x-p.x)*Math.cos(p.heading)+(c.z-p.z)*Math.sin(p.heading)
        })) };
      };
    })()`);
    const key = (code, pressed) => send('Input.dispatchKeyEvent', { type: pressed ? 'keyDown' : 'keyUp', code });
    await key('KeyR', true);
    await evaluate('__fernweh.tick(4)');
    await key('KeyR', false);
    await evaluate('__fernweh.tick(360)');
    const start = await evaluate('podFrame()');
    await key('KeyS', true);
    await evaluate('__fernweh.tick(120)');
    await key('KeyS', false);
    await evaluate('__fernweh.tick(8 * 120)');
    const deep = await evaluate('podFrame()');
    assert.equal(start.members.length, 2);
    assert.deepEqual(deep.members.map(c => c.id), start.members.map(c => c.id));
    assert.ok(deep.y < start.y - 8);
    assert.ok(deep.members.every(c => c.y < start.y - 7 && c.range < 16));
    assert.ok(deep.members[0].side * deep.members[1].side < 0, 'pod mates flank the swimmer');
    const sounds = await evaluate('contacts');
    assert.equal(sounds.filter(s => s.name === 'podWhistle').length, 1);
    assert.equal(sounds.filter(s => s.name === 'dolphinClick').length, 1);
    assert.ok(Number.isFinite(sounds.find(s => s.name === 'podWhistle').pan));
    await evaluate('__fernweh.tick(23 * 120)');
    assert.equal((await evaluate('podFrame()')).members.length, 0);
    assert.equal(logs.filter(s => s.startsWith('exception')).length, 0);
    console.log(`Two wild dolphins followed a real R call from ${(-start.y).toFixed(1)} to ${(-deep.y).toFixed(1)} m, swam on either side, and left. The player received one directional whistle.`);
  });
} finally { await server.close(); }
