// Sound and swim the shipping Blender geometry in the same basin coordinates
// used by the player, including when the older wave reaches the overhang.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { V } from '../src/core/math.js';
import { decodeChoirRidge, decodeChoirGill } from '../src/render/choir-reef-mesh.js';
import { createChoirReefContact } from '../src/world/choir-reef-contact.js';
import { GILL_PATH } from '../src/world/choir-gill.js';
import { createEcholocation } from '../src/sim/echolocation.js';

async function hull(name,decode) {
  const data = await readFile(new URL('../assets/'+name+'.bin',import.meta.url));
  return decode(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)).contactData;
}
const gill = await hull('choir-gill',decodeChoirGill);
const ridge = await hull('choir-ridge-2',decodeChoirRidge);
// A folded contact sheet with an open boundary makes inside/outside depend on
// the ray direction. Each physical lamella and the perforated fan are solids.
for (const {first,count} of gill.components) {
  const edges = new Map();
  for (let j=first;j<first+count;j+=3) for (let k=0;k<3;k++) {
    const a=gill.index[j+k], b=gill.index[j+(k+1)%3];
    const key=Math.min(a,b)*65536+Math.max(a,b);
    const edge=edges.get(key) ?? {uses:0,winding:0};
    edge.uses++;
    edge.winding+=a<b?1:-1;
    edges.set(key,edge);
  }
  assert.ok([...edges.values()].every(e=>e.uses===2 && e.winding===0),'open or inverted contact shell');
}
const center = [-112,-373,-508], up = [0,1,0], here = p => V.add(center,p);
const combined = createChoirReefContact(), gillOnly = createChoirReefContact(), ridgeOnly = createChoirReefContact();
const nave = here(GILL_PATH[3]), joint = here([-190,-133,203]);

let quiet, opened;
for (const [waveAge,reverse] of [[-1,0],[-1,1],[7.3,0],[9.2,1],[12,1],[-1,0]]) {
  const pose = {center,phase:-1,breath:0,waveAge,gill:{clock:3,reverse,flow:5-26*reverse}};
  const view = {choirRidge:pose};
  const all = combined(null,view,[ridge],gill);
  const old = ridgeOnly(null,view,[ridge]), tissue = gillOnly(null,view,[],gill);
  assert.ok(tissue.probe(joint)?.depth>.5 && old.probe(joint)?.depth>.5,'flank separated from the older shell');
  for (let i=1;i<GILL_PATH.length;i++) {
    const a = here(GILL_PATH[i-1]), b = here(GILL_PATH[i]);
    const forward = V.norm(V.sub(b,a));
    assert.equal(all.between(a,b),false,'blocked line of sight down the aisle');
    for (let j=0;j<20;j++) {
      const p = V.lerp(a,b,j/20);
      assert.equal(all.probe(p,forward),null,'inbound dolphin blocked');
      assert.equal(all.probe(p,V.scale(forward,-1)),null,'outbound dolphin blocked');
    }
  }
  const ceiling = all.raycast(nave,up,65);
  assert.ok(ceiling>12 && ceiling<43 && !old.raycast(nave,up,65),'missing overhead gill surface');
  assert.ok(all.probe(V.mad(nave,up,ceiling+.1))?.depth>.2,'camera entered the roof');
  assert.equal(all.between(nave,V.mad(nave,up,ceiling-.4)),false);
  assert.ok(all.between(nave,V.mad(nave,up,ceiling+.4)));
  const sonar = createEcholocation();
  sonar.update(.01,true,{form:'dolphin',pos:nave,x:nave[0],y:nave[1],z:nave[2],yaw:0,pitch:Math.PI/2},
    [],[1,0,0],()=>{}, {},undefined,undefined,null,null,all);
  assert.equal(sonar.pulse.target.kind,'rockFace');
  assert.ok(Math.abs(sonar.pulse.range-ceiling)<.001,'sonar disagrees with the chamber surface');
  assert.equal(all.raycast(nave,[1,0,0],60),null,'an open-water window was sealed');
  if (waveAge<0 && reverse) opened=ceiling;
  if (waveAge<0 && !reverse) {
    if (quiet!==undefined) assert.equal(ceiling,quiet,'ceiling remained raised after release');
    quiet=ceiling;
  }
}
assert.ok(opened-quiet>6,'the passage does not open around the swimmer');
console.log('Bidirectional hull clearance through both mouths. The attached ceiling sounds at '+
  quiet.toFixed(1)+' m resting and '+opened.toFixed(1)+' m during exhalation.');
