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
function meetChoir(rate, { ready = true, occluded = false, lookAway = false, hiddenSister = false, aspect = 16/9 } = {}) {
  const encounter = createAbyssalEye(42, {
    ...land,
    soundSeabed: (origin, direction) => occluded || (hiddenSister && direction[0] < -.18) ? { kind:'rockFace' } : null,
  });
  const events = [], stages = new Set();
  let firstLead, successor, closed = false;
  for (let i = 0; i < rate * 8; i++) {
    const time = i / rate;
    const pos = [-112 + 3 * Math.sin(time * .53), -373, -457];
    const listener = { form: 'dolphin', pos, x: pos[0], y: pos[1], z: pos[2], pitch: 0, yaw: 0 };
    const camera = { pos, forward: [0, 0, lookAway ? 1 : -1], right: [1,0,0], up: [0,1,0], fov: .99, aspect };
    encounter.step(1 / rate, listener, camera, time, ready,
      (event, animal) => events.push({ event, role: animal.choirRole, time }));
    const view = encounter.view;
    const members = [view, ...view.kin].sort((a, b) => a.choirRole - b.choirRole);
    const [singer, left, right] = members;
    if (!singer.choirBloom) stages.add('dark');
    if (singer.shut < .02 && left.choirReveal === 0) stages.add('solo');
    if (left.choirReveal > .15 && right.choirReveal < .08) stages.add('left');
    if (right.choirReveal > .97) stages.add('all');
    if (firstLead === undefined) {
      for (const watcher of [left, right]) {
        assert.equal(watcher.shut, 0, 'illumination must never open a watcher’s eyelids');
        const [ix, iy, iz] = V.norm([...watcher.eyeAim, 1]);
        const cp = Math.cos(watcher.pitch), sp = Math.sin(watcher.pitch);
        const c = Math.cos(watcher.yaw), s = Math.sin(watcher.yaw), ahead = iz * cp - iy * sp;
        const axis = [ix*c + ahead*s, iy*cp + iz*sp, ahead*c - ix*s];
        assert.ok(V.dot(axis, V.norm(V.sub(pos, watcher.eyePosition))) > .9999, 'watcher follows the swimmer before and after the light');
      }
    }
    if (right.choirReveal < .95) assert.equal(view.gaze, 0, 'there is time to see the reveal');
    if (firstLead === undefined && view.gaze > .24) {
      firstLead = view.lead;
      assert.ok(encounter.blink(() => {}));
    } else if (firstLead !== undefined && view.lead !== firstLead) {
      closed ||= members[firstLead].shut > .95;
      if (view.gaze > .12) { successor = view.lead; break; }
    }
  }
  return { events, stages: [...stages], successor, closed };
}
for (const rate of [60,120]) {
  const heard = meetChoir(rate);
  assert.deepEqual(heard.stages, ['dark','solo','left','all']);
  assert.deepEqual(heard.events.filter(e => e.event === 'choirNote').map(e => e.role), [0,1,2]);
  assert.ok(heard.events.find(e => e.event === 'sighting').time > heard.events.filter(e => e.event === 'choirNote').at(-1).time);
  assert.ok(heard.closed && heard.successor !== undefined, 'a visible sister takes over when the lead eye closes');
  for (const condition of [{ready:false}, {occluded:true}, {lookAway:true}]) {
    const quiet = meetChoir(rate, condition);
    assert.deepEqual(quiet.stages, ['dark']);
    assert.deepEqual(quiet.events, []);
  }
  for (const condition of [{hiddenSister:true}, {aspect:.45}]) {
    const partial = meetChoir(rate, condition);
    assert.ok(partial.events.some(e => e.event === 'choirNote') && !partial.events.some(e => e.event === 'sighting'),
      'a hidden or offscreen watcher cannot give the player a sighting of three eyes');
  }
}
// Swim back across the boundary with the shallower sentinel, then return.
// The closed eye and the already-open sisters retain their individual poses.
{
  const choir = createAbyssalEye(42, { ...land, soundSeabed: () => null });
  let time = 0, z = -445, blind, crossed = false, back = false;
  const notes = [];
  for (let i = 0; i < 350; i++) {
    time += 1/60;
    if (i >= 110 && i < 190) z += .85;
    if (i >= 190 && i < 270) z -= .85;
    const pos = [-104,-352,z], body = { form:'dolphin', pos, x:pos[0], y:pos[1], z, yaw:0, pitch:0 };
    choir.step(1/60, body, {pos,forward:[0,0,-1]}, time, true, (name,member) => {
      if (name === 'choirNote') notes.push(member.choirRole);
    });
    const v = choir.view;
    if (i === 108) {
      blind = v.choirRole;
      assert.equal(blind, 0);
      assert.ok(choir.blink(() => {}));
    }
    if (v.id === 'oculus-home' && blind !== undefined) {
      crossed = true;
      const distant = v.neighbours.find(a => a.choirRole === blind);
      assert.ok(distant.shut > .95 && distant.choirBloom === 1);
    } else if (crossed && v.id === 'oculus-choir' && !back) {
      const singer = [v,...v.kin].find(a => a.choirRole === blind);
      assert.ok(singer.shut > .95 && singer.choirBloom === 1);
      back = true;
    }
  }
  assert.ok(crossed && back && notes.filter(role => role === 0).length === 1);
}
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

// A camera glance is enough after the swimmer crosses the Choir. Its opening
// eye and the creature's much slower breath are two independent encounters.
function passTheChoir(rate, reverse, blocked, streamed, ridgeAssets) {
  const eye = createAbyssalEye(42,{...land, soundSeabed:()=>null});
  const events=[], phases=[];
  const side = reverse ? -1 : 1;
  for (let i=0; i<20*rate; i++) {
    const time=i/rate;
    const transit = Math.max(0, Math.min(1,(time-4)/4));
    const pos = [-108,-371,-508+side*(80-166*transit)];
    const body = { pos,form:'dolphin',x:pos[0],y:pos[1],z:pos[2],yaw:Math.PI/2,pitch:0 };
    const watching = time < 4 ? -side : time < 8.5 ? 0 : side;
    const forward = watching ? [0,0,watching] : [0,1,0];
    const up = watching ? [0,1,0] : [0,0,1];
    const camera = {pos,forward,right:V.norm(V.cross(forward,up)),up,aspect:16/9,fov:1.04};
    const obstructed = {between:(from,to)=>blocked && time>8 && to[0]<-132};
    eye.step(1/rate,body,camera,time,true,(action,source)=>events.push({action,time,source}),streamed || time<8,obstructed,ridgeAssets?.(time));
    phases.push(eye.view.choirReef.phase);
  }
  return { eye, phases, breaths: events.filter(e=>e.action==='reefBreath'), events };
}
for (const rate of [60,120]) for (const reverse of [true,false]) {
  const pass=passTheChoir(rate,reverse,false,true);
  assert.equal(pass.breaths.length,1);
  assert.ok(pass.breaths[0].time>8.7 && pass.phases.at(-1)===1);
  assert.ok(!pass.events.some(e=>e.action==='fold'));
  assert.ok(passTheChoir(rate,reverse,true,true).phases.every(p=>p===-1));
  assert.ok(passTheChoir(rate,reverse,false,false).phases.every(p=>p===-1));
}
console.log('Across both sides at 60/120 Hz a visible return glance earns one breath; a missing reef or hidden eye stays silent.');

for (const rate of [60,120]) {
  const delayed = passTheChoir(rate,false,false,true,time=>({ridgeSettled:time>=10,ridgeContacts:[true,true,true]}));
  assert.equal(delayed.breaths.length,1);
  assert.ok(delayed.breaths[0].time>=10.30-1/rate-.00001);
  const echoes = delayed.events.filter(e=>e.action==='ridgeLift');
  assert.equal(echoes.length,1);
  assert.ok(Math.abs(echoes[0].time-delayed.breaths[0].time - 402.39/62)<1/rate);
  assert.deepEqual(echoes[0].source.center,[-323,-445,-292]);
  assert.ok(echoes[0].source.range>370);
  const missing = passTheChoir(rate,false,false,true,()=>({ridgeSettled:true,ridgeContacts:[true,true,null]}));
  assert.equal(missing.breaths.length,1);
  assert.ok(!missing.events.some(e=>e.action==='ridgeLift'));
}
console.log('Slow streaming holds the inhale. A missing crown stays silent, and a loaded one sounds once at its own position.');

{
  const {eye,breaths} = passTheChoir(60,false,false,true);
  let time = 20-1/60, away = false;
  const sounds = [];
  // Leave the home survey entirely, then return on the same dive. Passing
  // another pod or unloading the home territory must not restart its clock.
  for (let i=0; i<=2400; i++) {
    time += 1/60;
    const pos = [-108-Math.min(i,2400-i),-371,-594];
    const body = {form:'dolphin',pos,x:pos[0],y:pos[1],z:pos[2],pitch:0,yaw:-Math.PI/2};
    eye.step(1/60,body,{pos,forward:[0,0,1]},time,true,e=>sounds.push(e));
    if (!eye.view?.choirRidge) away = true;
  }
  assert.ok(away);
  assert.equal(eye.view.choirRidge.waveAge,time-breaths[0].time);
  assert.ok(!sounds.includes('ridgeLift') && !sounds.includes('reefBreath'));
}
