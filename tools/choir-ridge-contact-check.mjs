// Track the one breath through the shipping Blender shells, including the two
// independently streamed joints, and cast a real dolphin sounding at the crown.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {V} from '../src/core/math.js';
import {decodeChoirReef, decodeChoirRidge} from '../src/render/choir-reef-mesh.js';
import {createChoirReefContact} from '../src/world/choir-reef-contact.js';
import {RIDGE_BOUNDS} from '../src/world/choir-ridge.js';
import {nearbyAbyssalTerritories} from '../src/world/abyssal-eye.js';
import {reefPose} from '../src/sim/unblinking-choir.js';
import {createEcholocation} from '../src/sim/echolocation.js';

async function load(name,decode) {
  const bytes = await readFile(new URL('../assets/'+name+'.bin',import.meta.url));
  return decode(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
}
const core = (await load('choir-reef',decodeChoirReef)).contactData;
const forms = await Promise.all(RIDGE_BOUNDS.map((_,i) => load('choir-ridge-'+i,decodeChoirRidge)));
const hulls = forms.map(f => f.contactData);
const site = {id:'oculus-choir',x:-112,y:-373,z:-508}, center = [site.x,site.y,site.z];
const view = {kin:[],neighbours:[]}, contact = createChoirReefContact();
function anatomy(age,hullsHere = hulls,coreSite = site) {
  const clock = age >= 0 ? {breathAt:0} : null;
  view.choirReef = reefPose(coreSite,clock,age);
  view.choirRidge = reefPose(site,clock,age);
  return contact(core,view,hullsHere);
}

function joint(mesh,axial) {
  const ring = new Set();
  for (let i=0; i<mesh.axial.length; i++) if (mesh.axial[i]===axial) {
    ring.add([...mesh.position.slice(3*i,3*i+3),...mesh.breathDelta.slice(3*i,3*i+3)].join(','));
  }
  return ring;
}
for (let i=0; i<forms.length; i++) {
  const bounds = RIDGE_BOUNDS[i];
  const hull = hulls[i];
  for (const {first,count} of hull.components) {
    const edges = new Map();
    for (let j=first; j<first+count; j+=3) for (let k=0; k<3; k++) {
      const a = hull.index[j+k], b = hull.index[j+(k+1)%3], key = Math.min(a,b)*65536+Math.max(a,b);
      edges.set(key,(edges.get(key)??0)+1);
    }
    assert.ok([...edges.values()].every(n=>n===2), 'open boundary in a solid shell');
  }
  for (const data of [...forms[i],hulls[i]]) {
    for (let j=0; j<data.position.length; j++) {
      const k = j%3, p = data.position[j], q = p+data.breathDelta[j];
      assert.ok(Math.min(p,q)>=bounds.min[k] && Math.max(p,q)<=bounds.max[k], 'section leaves its preload volume');
    }
    if (i===0) continue;
    const axial = Math.min(...data.axial), ring = joint(data,axial);
    for (const prev of [...forms[i-1],hulls[i-1]]) {
      const other = joint(prev,axial);
      assert.ok([...ring].filter(p => other.has(p)).length >= 24, 'a junction splits when a neighbour changes detail or lifts');
    }
  }
}
// The root is buried in the old mantle through the whole cycle. Check an
// interior point against each exported solid separately.
const mantle = createChoirReefContact(), root = createChoirReefContact();
for (const age of [0,4.1,7,14]) {
  anatomy(age);
  const a = mantle(core,view), b = root(null,view,[hulls[0]]), from = V.add(center,[-100,25,-44]);
  const down = [0,-1,0], depths = [a,b].map(body=>body.raycast(from,down,140));
  assert.ok(depths.every(Number.isFinite));
  const overlap = V.mad(from,down,Math.max(...depths)+2);
  assert.ok(a.probe(overlap)?.depth>.5 && b.probe(overlap)?.depth>.5,'the living seam detaches from the old reef');
}
const down = [0,-1,0], shoulder = V.add(center,[-129,40,23]), crown = V.add(center,[-211,40,216]);
const cast = (collider,p) => collider.raycast(p,down,250);
const rocky = anatomy(-1), rest = cast(rocky,crown), shoulderRest = cast(rocky,shoulder);
assert.ok(rest>50 && rest<180 && shoulderRest>50);
const early = anatomy(4.4);
assert.equal(cast(early,crown),rest);
assert.ok(shoulderRest-cast(early,shoulder)>1.5);
const late = anatomy(9.7);
assert.equal(view.choirReef.breath,0);
assert.ok(Math.abs(cast(late,shoulder)-shoulderRest)<.02);
const lift = rest-cast(late,crown);
assert.ok(lift>10, 'the distant crown is still raised after the near breath has finished');
const rim = V.mad(crown,down,rest-lift);
assert.ok(late.between(crown,V.mad(rim,down,.5)) && !late.between(crown,V.mad(rim,down,-.5)));
const hit = late.probe(V.mad(rim,down,.05));
assert.ok(hit?.depth>.24 && hit.ny>0);
const sonar = createEcholocation();
sonar.update(.01,true,{form:'dolphin',pos:crown,x:crown[0],y:crown[1],z:crown[2],pitch:-Math.PI/2,yaw:0},
  [],[1,0,0],()=>{}, {},undefined,undefined,null,null,late);
assert.equal(sonar.pulse.target.kind,'rockFace');
assert.ok(Math.abs(sonar.pulse.range-(rest-lift))<.001);

// An adjacent eye may take focus. The home's physical body keeps its own origin.
const remote = {...site,id:'other',x:site.x+1400};
assert.equal(cast(anatomy(9.7,[null,null,hulls[2]],remote),crown),rest-lift);
assert.equal(cast(anatomy(9.7,[hulls[0],hulls[1],null],remote),crown),null);
assert.equal(cast(anatomy(20),crown),rest);
const tip = V.add(center,[-232,-125,297]);
const body = {x:tip[0],y:tip[1],z:tip[2]}, land = {heightAt:()=>-760};
assert.ok(nearbyAbyssalTerritories(42,body,land).some(s=>s.canyonRidge));
assert.ok(!nearbyAbyssalTerritories(9,body,land).some(s=>s.canyonRidge));
console.log('Three sealed sections share both moving joints. At the crown, sonar and contact follow a '+lift.toFixed(2)+' m lift after the original reef has settled.');
