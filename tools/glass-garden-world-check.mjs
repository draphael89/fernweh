// Run without a GPU to check the exported skeleton, its hollow interior, and
// settlement's independence from the direction a deep-water site was entered.
import assert from 'node:assert/strict';
import { createGlassGarden } from '../src/world/glass-garden.js';
import { createGardenContact } from '../src/world/glass-garden-contact.js';
import { GLASS_GARDEN_RIBS } from '../src/world/glass-garden-ribs.js';

const body = (x,y,z) => ({ x,y,z,form:'dolphin' });
let reads = 0;
const flat = { heightAt: () => -330, readBedPatch() { reads++; return this.heightAt; } };
const first = createGlassGarden(42,flat);
first.step(body(-115,-4,-227));
assert.equal(reads,0);
first.step(body(-115,-218,-227));
const roots = first.roots;
assert.equal(roots.length,26);
assert.deepEqual(new Set(roots.map(root => root.kind)),new Set([0,1,2]));
const other = createGlassGarden(42,flat);
other.step(body(-105,-350,-315));
assert.deepEqual(other.roots,roots);
const initial = reads;
for (let z = -262; z < -210; z++) first.step(body(-115,-226,z));
assert.equal(reads,initial);
const root = roots[9], [x,y,z] = root.crown;
assert.equal(first.landmark([x,y+2,z+4],[0,0,-1],8,.80)?.id,root.site);
assert.equal(first.landmark([x,y+2,z+4],[0,0,-1],8,.80,{[root.site]:true}),null);
const rim = { x:0, y:-330, z:0, scale:2, yaw:0, lean:0, kind:1 };
const near = createGardenContact(), pos = [0,-316,0];
assert.equal(near([rim],null,pos),null);
const contact = near([rim],GLASS_GARDEN_RIBS,pos);
const rail = GLASS_GARDEN_RIBS[1][7].at(-2);
const joint = [rail[0]*2,-330+rail[1]*2,rail[2]*2];
const lens = contact(joint);
assert.ok(lens?.depth > .23 && Math.abs(Math.hypot(lens.nx,lens.ny,lens.nz)-1)<1e-6);
assert.ok(contact([joint[0],joint[1],joint[2]+2.28],[0,0,-1]),'the rostrum contacts the same rail');
for (let f = 0; f < 6; f+=.1) {
  assert.equal(contact([-.8,-316,6-f]),null,'the camera enters the broken mouth');
  assert.equal(contact([-.8,-316,6-f],[0,0,-1]),null,'the whole dolphin clears the opening');
}
assert.equal(near([rim],GLASS_GARDEN_RIBS,[320,-310,0]),null);
first.step(body(0,-4,0));
assert.equal(first.roots.length,0);
const distant = createGlassGarden(386,flat);
distant.step(body(-30*445,-330,-14*445));
assert.ok(distant.roots.length > 4 && distant.roots.every(r=>r.site !== 'sea-glass-home'));
const dry = createGlassGarden(386,{heightAt:()=>5});
dry.step(body(-30*445,-330,-14*445));
assert.equal(dry.roots.length,0);
console.log('Glass Garden settled 26 crowns from both directions. Its exported rail stops the rostrum and camera, and the broken chamber stays open.');
