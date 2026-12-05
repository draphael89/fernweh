// Verify the drift using the shipping swimmer, including an unchanged hull
// heading that translates backwards through the water during exhalation.
import assert from 'node:assert/strict';
import { V } from '../src/core/math.js';
import { GILL_PATH, gillSection } from '../src/world/choir-gill.js';
import { createGillBreath } from '../src/sim/choir-gill.js';
import { createSwimmer } from '../src/sim/swimming.js';
import { createAbyssalEye } from '../src/sim/abyssal-eye.js';

const home = [-112,-373,-508], local = GILL_PATH[3], center = V.add(local,home);
const land = {seed:42,heightAt:()=>-755,soundSeabed:()=>null};
const {direction} = gillSection(local), heading = Math.atan2(direction[0],-direction[2]);
function groundSpeed(gill,speed) {
  const swimmer = createSwimmer(land), dt = 1/120;
  swimmer.place({x:center[0],y:center[1],z:center[2],yaw:heading,speed,pitch:0});
  swimmer.update(dt,{}, {distance:Infinity,choirRidge:{gill}});
  assert.equal(swimmer.state.yaw,heading);
  return V.dot(V.sub(swimmer.state.pos,center),direction)/dt;
}
for (const hz of [60,120]) {
  const breath = createGillBreath(), dt = 1/hz;
  const past = V.add(local,[0,35,0]);
  for (let i=0;i<6*hz;i++) assert.equal(breath.step(dt,past,true).velocity,null);
  const intake = breath.step(dt,GILL_PATH[0],true);
  assert.ok(intake.flow>0 && !intake.reverse);
  let reversed = null, turns = 0, last = intake, firstNegative;
  for (let i=0;i<12*hz;i++) {
    const now = breath.step(dt,local,true);
    if (now.turning) turns++;
    if (!firstNegative && now.flow<0) firstNegative=(i+1)*dt;
    assert.ok(Math.abs(now.travel-last.travel - (now.flow+last.flow)*dt*.5)<1e-6);
    if (now.reverse>.999) reversed=now;
    last=now;
  }
  assert.equal(turns,1);
  assert.ok(firstNegative>.7 && firstNegative<1.2 && last.flow===5);
  assert.ok(groundSpeed(last,13)>16 && groundSpeed(reversed,13)<-6 && groundSpeed(reversed,60)>35);
  const still = breath.step(dt*100,local,false);
  assert.ok(last.clock===still.clock && last.travel===still.travel && !still.velocity);
  for (let i=0;i<4*hz;i++) breath.step(dt,past,true);
  for (let i=0;i<3*hz;i++) if (breath.step(dt,local,true).turning) turns++;
  assert.equal(turns,2);
}

// Streaming the other ridge chunks alone must never move a swimmer. Gate a
// real encounter on the native gill being present; its pressure sound is local.
for (const loaded of [false,true]) {
  const eye = createAbyssalEye(42,land), heard=[];
  for (let i=0;i<360;i++) {
    eye.step(1/120,{form:'dolphin',pos:center,x:center[0],y:center[1],z:center[2],pitch:0,yaw:heading},
      {pos:center,forward:direction},i/120,true,(name,source)=>heard.push({name,source}),true,null,{gill:{loaded}});
  }
  const gill=eye.view.choirRidge.gill, calls=heard.filter(e=>e.name==='gillTurn');
  assert.equal(calls.length,loaded?1:0);
  if (loaded) {
    assert.ok(gill.flow < -19);
    assert.deepEqual(calls[0].source.center,center);
  } else assert.equal(gill,undefined);
}
console.log('60/120 Hz: the current reverses ground travel at cruise, permits swimming through at speed, and stays inside the loaded gill.');
