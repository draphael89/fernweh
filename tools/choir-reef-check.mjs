// The collision hull in the shipping Blender asset must breathe with the skin.
// Cast real soundings at the large arches and pass through the intervening water.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeChoirReef } from '../src/render/choir-reef-mesh.js';
import { createChoirReefContact } from '../src/world/choir-reef-contact.js';
import { nearbyAbyssalTerritories, choirReefDistance } from '../src/world/abyssal-eye.js';
import { lookBackAtChoir, reefPose, REEF_BREATH_SECONDS } from '../src/sim/unblinking-choir.js';
import { createEcholocation } from '../src/sim/echolocation.js';
import { V } from '../src/core/math.js';

const file = await readFile(new URL('../assets/choir-reef.bin',import.meta.url));
const bytes = file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength);
const [near,far] = decodeChoirReef(bytes);
assert.ok(near.index.length > far.index.length && far.index.length > 0);
assert.throws(()=>decodeChoirReef(bytes.slice(0,-4)));
const {contactData} = decodeChoirReef(bytes);
for (const {first,count} of contactData.components) {
  // Inside/outside queries depend on every physical shell having two faces
  // at each edge, including the small caps of the moving ocular peduncles.
  const edges = new Map(), indices = contactData.index;
  for (let j=first; j<first+count; j+=3) for (let k=0; k<3; k++) {
    const a=indices[j+k], b=indices[j+(k+1)%3], key=Math.min(a,b)*65536+Math.max(a,b);
    edges.set(key,(edges.get(key)??0)+1);
  }
  assert.ok([...edges.values()].every(count=>count===2),'a structural shell has an open edge');
}
const center = [-112,-373,-508], site = {id:'test',x:center[0],y:center[1],z:center[2]};
const tip = V.add(center,[-224,-161,-139]);
assert.ok(V.dist(tip,center)>300 && choirReefDistance(site,tip)===0);
assert.ok(nearbyAbyssalTerritories(42,{x:tip[0],y:tip[1],z:tip[2]},{heightAt:()=>-640})
  .some(s=>s.id==='oculus-choir'),'the western flank remains present outside the eyes’ territory');
for(let i=0;i<near.position.length;i+=3) {
  const p=[0,1,2].map(k=>center[k]+near.position[i+k]+near.breathDelta[i+k]);
  assert.equal(choirReefDistance(site,p),0,'the inhaled mesh extends outside its streaming bounds');
}
const clock = {arrival:[0,0,1]}, after = [0,0,-56], approach=[0,0,58];
const contact = createChoirReefContact();
const forward = [0,0,1];
for (const rate of [60,120]) {
  let time=0, starts=0;
  function look(seconds,offset,seen,ready) {
    for (let i=0;i<Math.round(seconds*rate);i++) {
      time+=1/rate;
      if (lookBackAtChoir(clock,offset,1/rate,time,seen,ready)) starts++;
    }
  }
  look(1,approach,true,true); look(1,after,false,true); look(1,after,true,false);
  assert.equal(starts,0);
  look(.5,after,true,true); look(11,after,true,true);
  assert.equal(starts,1,'the organism takes exactly one breath');
  const amplitude=s=>reefPose(site,clock,clock.breathAt+s*REEF_BREATH_SECONDS).breath;
  assert.equal(amplitude(0),0); assert.ok(amplitude(.43)>.999);
  assert.ok(amplitude(.16)<amplitude(.31) && amplitude(.62)>amplitude(.81));
  assert.equal(amplitude(1.01),0);
  delete clock.breathAt; clock.lookBack=0;
}
const view = {kin:[],neighbours:[]};
function anatomy(phase) {
  view.choirReef=reefPose(site,{breathAt:0},phase*REEF_BREATH_SECONDS);
  return contact(contactData,view);
}
assert.equal(contact(null,view),null);
const hits = [], movement = [];
for (const phase of [0,.43,1]) {
  const reef=anatomy(phase);
  const source=V.add(center,[0,-44,-90]), hit=reef.raycast(source,forward,170);
  assert.ok(hit>5 && hit<90);
  const edge=V.mad(source,forward,hit);
  const solid=reef.probe(V.mad(edge,forward,.1));
  assert.ok(solid.depth>.24 && V.dot(forward,[solid.nx,solid.ny,solid.nz])<-.1);
  assert.ok(reef.between(source,V.mad(edge,forward,.4)));
  assert.ok(!reef.between(source,V.mad(edge,forward,-.4)));
  assert.equal(reef.raycast(V.add(center,[14,46,-90]),forward,170),null);
  const dolphin = V.mad(edge,forward,-2.27);
  assert.ok(!reef.probe(dolphin) && reef.probe(dolphin,forward),'the nose reaches rock before the camera probe');
  const sonar=createEcholocation();
  sonar.update(.01,true,{form:'dolphin',pos:source,x:source[0],y:source[1],z:source[2],pitch:0,yaw:Math.PI},
    [],[1,0,0],()=>{}, {},undefined,undefined,null,null,reef);
  assert.equal(sonar.pulse.target.kind,'rockFace');
  assert.ok(Math.abs(sonar.pulse.range-hit)<.01);
  hits.push(hit);
  // Sample several passages across the scored upper rim; at least one sight
  // line must switch between open water and actual anatomy on the inhale.
  const section=[];
  for(let x=-78;x<82;x+=2) section.push(reef.raycast(V.add(center,[x,0,-90]),forward,170));
  movement.push(section);
}
assert.equal(hits[0],hits[2]); assert.ok(Math.abs(hits[0]-hits[1])>.5);
assert.deepEqual(movement[0],movement[2]);
assert.ok(movement[0].some((d,i)=>(d===null)!==(movement[1][i]===null)));
console.log('One slow breath. Watertight Blender shells, open arches, moving sonar, blocked sightlines and nose contact verified.');
