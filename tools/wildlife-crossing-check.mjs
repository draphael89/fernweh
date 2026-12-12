// Follow naturally stocked animals with the controls, then remove one ID from the
// frozen frame to measure how much of that particular animal reached the screen.
import assert from 'node:assert/strict';
import { Life, SIM_DT } from '../src/life/sim.js';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

function serpentReach() {
  const life = new Life({ seed: 42, land: { biome: () => 'lagoon', height: () => -1200 } });
  const serpent = life.spawn('serpent', 0, 0, { hunger: 0.8 });
  const fish = life.spawn('fish', 0, 0);
  const wolf = life.spawn('wolf', 0, 0, { hunger: 0.15 });
  life.time = 100;
  const playerAt = (form, y) => {
    life.setPlayer({ form, x: 0, z: 0, y, heading: 0, speed: 9, swimming: form === 'dolphin' });
    life.rebuild();
  };
  playerAt('bird', 3);
  life.rng = () => 0; // A low bird passes the original chance to wake the serpent.
  life.serpent(serpent, SIM_DT);
  assert.equal(serpent.state, 'rise');
  playerAt('dolphin', -1000);
  assert.equal(life.player.S.realm, 'water');
  wolf.group.hunt = { id: 0, running: true };
  life.wolf(wolf, SIM_DT);
  assert.equal(wolf.group.hunt, null, 'a shore pack drops its old target when the traveller dives');
  serpent.stateT = 3;
  life.serpent(serpent, SIM_DT);
  assert.equal(serpent.state, 'calm', 'diving out of reach ends a surface pursuit');
  serpent.cool = 0;
  life.serpent(serpent, SIM_DT);
  assert.equal(serpent.state, 'calm', 'a hungry serpent cannot sense a dolphin a kilometre down');
  assert.equal(life.danger(fish), null);
  playerAt('dolphin', -3);
  assert.equal(life.danger(fish)?.o, life.player, 'fish can sense a nearby dolphin');
  life.serpent(serpent, SIM_DT);
  assert.equal(serpent.target, 0);
  assert.equal(serpent.state, 'rise');
  serpent.stateT = 3;
  life.serpent(serpent, SIM_DT);
  assert.equal(life.events.some(e => e.type === 'caught'), false, 'horizontal overlap alone cannot catch a dolphin');
  playerAt('dolphin', serpent.y + 2);
  life.serpent(serpent, SIM_DT);
  assert.equal(life.events.at(-1).type, 'caught', 'the same predator can reach a nearby dolphin');
}

serpentReach();
const server = await startServer({ quiet: true });
try {
  await withPage({ width: 1100, height: 620 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?seed=42&paused=1&quality=1&mode=title&calm=1' });
    await waitFor('window.__fernweh?.ready', 'game');
    await evaluate(`(() => {
      const f = __fernweh;
      __fernweh.begin(true);
      f.step(2);
      f.teleport({x:0,y:33,z:0});
      f.teleport({x:-100,y:33,z:-800});
      f.setTime(11.8);
      const { living, flight, traveller, camera, land, clock, renderer } = f.debug;
      const bodies = renderer.solids.find(s => s.species?.serpent);
      window.wildApproach = (species) => {
        const live = c => c.sp === species && c.alive && !c.gone;
        let c = living.life.creatures.find(live);
        if (species === 'dolphin') {
          // Following a serpent can carry the survey beyond the original pod.
          // Relocate to the reef before starting the next independent plunge.
          if (!c) {
            f.teleport({ x: 0, y: 33, z: 0 });
            c = living.life.creatures.find(live);
          }
          if (!c) throw new Error('no wild dolphin in the reef survey');
          // Wait for a real breath before attempting to follow a pod from the air.
          const pod = c.group;
          for (let i = 0; i < 630; i++) {
            c = pod.members.find(c => live(c) && c.y > -0.24 && c.y < 0.03 && c.y < c.py);
            if (c) break;
            living.life.step(1/15);
          }
          if (!c) throw new Error('the wild pod never came up to breathe');
        }
        const radius = species === 'serpent' ? 45 : 35;
        const dx = Math.cos(c.heading) * radius, dz = Math.sin(c.heading) * radius;
        traveller.reset();
        flight.place({ x:c.x+dx, y:species === 'serpent' ? 8 : 5, z:c.z+dz,
          yaw:Math.atan2(-dx,dz), pitch:species === 'serpent' ? -0.49 : -0.28, speed:24 });
        land.update(c.x,c.z,clock.state().key,{all:true,immediate:true});
        camera.mode = 'eyes';
        camera.snap();
        for (let i=0; i<40; i++) traveller.aim(1/25);
        return c.id;
      };
      window.wildPixels = (id) => {
        const gl = renderer.gl;
        const original = bodies.makeReady;
        const capture = () => {
          renderer.frameCount = 120;
          renderer.resetHistory();
          f.capture(8);
          const buffer = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
          gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,buffer);
          return buffer;
        };
        const visible = capture();
        const seen = bodies.state.map.get(id)?.seen === bodies.state.frame - 1;
        let realms;
        try {
          bodies.makeReady = function(frame,view,planes) {
            realms = [...new Set(view.creatures.map(c => living.life.byId.get(c.id)?.S.realm))];
            original.call(this,frame,{...view,creatures:view.creatures.filter(c => c.id !== id)},planes);
          };
          const absent = capture();
          let pixels = 0;
          for (let i=0; i<visible.length; i+=4) {
            const r = Math.abs(visible[i] - absent[i]);
            const g = Math.abs(visible[i+1] - absent[i+1]);
            const b = Math.abs(visible[i+2] - absent[i+2]);
            if (Math.max(r,g,b) > 18) pixels++;
          }
          return { pixels, seen, realms, player:living.life.player?.sp, gl:gl.getError() };
        } finally { bodies.makeReady = original; }
      };
    })()`);
    const setKey = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code });
    for (const species of ['serpent', 'dolphin']) {
      const id = await evaluate(`wildApproach('${species}')`);
      const air = await evaluate(`wildPixels(${id})`);
      assert.ok(air.seen);
      if (species === 'dolphin') assert.ok(air.pixels > 70, 'the tracked wild dolphin is visible from the air');
      await setKey('KeyS', true);
      await setKey('ShiftLeft', true);
      for (let t = 0; t < 150 && await evaluate("__fernweh.info().form !== 'dolphin'"); t += 4) {
        await evaluate('__fernweh.step(4);true');
      }
      await setKey('KeyS', false);
      await setKey('ShiftLeft', false);
      assert.equal(await evaluate('__fernweh.info().form'), 'dolphin');
      if (species === 'dolphin') await setKey('KeyW', true);
      await evaluate(`__fernweh.step(${species === 'serpent' ? 42 : 43});true`);
      await setKey('KeyW', false);
      const sea = await evaluate(`wildPixels(${id})`);
      assert.deepEqual(sea.realms, ['water']);
      assert.equal(sea.player, 'dolphin');
      assert.ok(sea.seen && sea.pixels > (species === 'serpent' ? 3000 : 150), JSON.stringify(sea));
      assert.equal(sea.gl, 0);
      console.log(`${species} #${id} remained in the simulation through the plunge: ${sea.pixels} visible underwater pixels.`);
    }
    const fishId = await evaluate(`(() => {
      const { living, land, clock, traveller, camera } = __fernweh.debug;
      const swimmer = traveller.body();
      const fish = living.life.creatures.find(c => c.sp === 'fish' && c.alive && !c.gone && c.y < -0.5 &&
        Math.hypot(c.x - swimmer.x, c.z - swimmer.z) < 500 && living.habitat.height(c.x,c.z) < -10);
      const dx = Math.cos(fish.heading) * 5, dz = Math.sin(fish.heading) * 5;
      land.update(fish.x, fish.z, clock.state().key, {all:true, immediate:true});
      traveller.dive({x:fish.x+dx,y:fish.y-1,z:fish.z+dz,yaw:Math.atan2(-dx,dz),pitch:0.20,speed:5,quiet:true});
      camera.snap();
      for (let i=0; i<40; i++) traveller.aim(1/25);
      return fish.id;
    })()`);
    const fish = await evaluate(`wildPixels(${fishId})`);
    assert.ok(fish.seen && fish.pixels > 40, JSON.stringify(fish));
    console.log(`School fish #${fishId} contributed ${fish.pixels} individually identifiable pixels.`);
    await send('Page.navigate', { url: server.url + '?hunt=a&seed=42&paused=1&mode=title' });
    await waitFor('window.__fernweh?.ready', 'hunt');
    const hunt = await evaluate(`(() => {
      __fernweh.begin(true);
      __fernweh.step(16);
      const { life } = __fernweh.debug.living;
      const eagle = life.creatures.find(c => c.sp === 'eagle' && c.alive);
      life.setState(eagle, 'stoop');
      eagle.target = 0;
      life.eagle(eagle,1/15);
      return [life.player.sp,life.player.S.realm,eagle.state];
    })()`);
    assert.deepEqual(hunt,['dolphin','water','calm']);
    assert.deepEqual(logs.filter(l => /^(exception|error):/.test(l)), []);
  });
} finally {
  await server.close();
}
