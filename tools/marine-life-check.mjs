// Approach a living echo with the normal camera and keys. Its world-space course
// also drives the drawn oarfish, including the recorded discovery position.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?seed=42&paused=1&quality=1&mode=title' });
    await waitFor('window.__fernweh?.ready', 'game');
    await evaluate("document.getElementById('sea').click(); __fernweh.step(8); true");
    const key = (code) =>
      send('Input.dispatchKeyEvent', { type: 'keyDown', code }).then(() =>
        send('Input.dispatchKeyEvent', { type: 'keyUp', code }),
      );
    const state = await evaluate(`(async () => {
      const f=__fernweh,d=f.debug;
      const {silverOar}=await import('/src/world/oarfish.js');
      const getAnimal=()=>silverOar(f.info().tick/120,d.land,-29,-139);
      f.teleport({x:-29,y:20,z:-139});
      window.approachOar = (offset, facing) => {
        const animal=getAnimal();
        d.traveller.dive({x:animal.x,y:animal.y,z:animal.z+offset,yaw:facing,pitch:0,speed:5,quiet:true});
        d.camera.snap();
        for(let i=0;i<18;i++)d.traveller.aim(0.03);
      };
      // Keep the animal behind the camera, inside the normal discovery radius.
      approachOar(11,Math.PI);
      f.step(68);
      const behind=f.info().found.includes('sea-silver-oar');
      approachOar(28,0);
      f.step(2);
      const before=f.info().found.includes('sea-silver-oar');
      const a=getAnimal(),b=silverOar(f.info().tick/120+12,d.land,-29,-139);
      return {behind,before,travel:Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)};
    })()`);
    assert.equal(state.behind, false, 'an unseen oarfish does not enter the journal');
    assert.equal(state.before, false, 'the dolphin starts outside discovery range');
    assert.ok(state.travel > 7, 'the echo source must move');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyR' });
    await evaluate('__fernweh.step(1);true');
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyR' });
    await evaluate('__fernweh.step(85);true');
    assert.match(await evaluate("document.getElementById('toast').textContent"), /moving echo/i);
    for (let i = 0; i < 7; i++) {
      await evaluate('__fernweh.step(30);true');
      if (await evaluate("__fernweh.info().found.includes('sea-silver-oar')")) break;
    }
    const observed = await evaluate(`(() => {
      const d=__fernweh.debug,w=d.wonders.found['sea-silver-oar'];
      return {entry:w, fish:d.renderer.undersea.groups.oarfish.n, gl:d.renderer.gl.getError()};
    })()`);
    assert.equal(observed.entry?.kind, 'oarfish');
    assert.ok(observed.entry.depth > 55 && observed.fish > 0);
    assert.equal(observed.gl, 0);
    await key('KeyJ');
    const journal = await evaluate("document.getElementById('journal').innerText");
    assert.match(journal, /The Silver Oar/);
    assert.match(journal, /Oarfish · \d+ m deep/i);
    await send('Page.navigate', { url: server.url + '?seed=1701&paused=1&quality=1&mode=title' });
    await waitFor('window.__fernweh?.ready', 'warm coast');
    const sounding = await evaluate(`(async () => {
      const f = __fernweh, d = f.debug;
      const { blueHoleCell, nearbyBlueHole } = await import('/src/world/blue-holes.js');
      document.getElementById('sea').click();
      const { x, z, radius } = blueHoleCell(1701, -7, 18);
      f.teleport({ x, y: 35, z });
      const r = radius * 1.13;
      const depths = d.land.query([[x,z],[x+r,z],[x-r,z],[x,z+r],[x,z-r]], 2).map(p => p.h);
      const rim = depths.slice(1).sort((a,b) => a-b)[2];
      const site = nearbyBlueHole(1701, x, z, d.land);
      d.traveller.dive({ x, y: rim+1, z: z+16, yaw: 0, pitch: -1.13, speed: 10, quiet: true });
      d.camera.snap();
      d.camera.mode = 'eyes';
      f.input.hold('down');
      for (let i=0; i<15 && !d.wonders.found[site.id]; i++) f.step(100);
      f.input.releaseAll();
      return { site, floor: depths[0], rim, entry: d.wonders.found[site.id], gl: d.renderer.gl.getError() };
    })()`);
    assert.equal(sounding.site.id, 'sea-well--7.18');
    assert.ok(Math.abs(sounding.floor - sounding.site.floor) < 0.25, 'chart and terrain agree');
    assert.ok(sounding.rim - sounding.floor > 140, 'the limestone shaft opens beneath the shelf');
    assert.equal(sounding.entry?.kind, 'blueHole');
    assert.equal(sounding.gl, 0);
    // Stage the existing pod/serpent event chain in a clear part of the shaft.
    // The real listener and journal decide which events the swimmer can perceive.
    const encounter = await evaluate(`(() => {
      const f = __fernweh, d = f.debug, life = d.living.life;
      const x = -3240.57, z = 9359.68;
      d.traveller.dive({ x, y: -90, z, yaw: 0, pitch: 0, speed: 4, quiet: true });
      d.camera.snap();
      for (let i = 0; i < 16; i++) d.traveller.aim(.03);
      f.step(2);
      const me = d.traveller.body();
      const pod = life.spawn('dolphin', x+249, z), fish = life.spawn('fish', x, z-9);
      const serpent = life.spawn('serpent', x-18, z+15);
      const calls = [], original = d.audio.event;
      d.audio.event = (name, data) => {
        calls.push({name, ...data});
        original(name, data);
      };
      try {
        life.emit('howl', [{ id: -1, sp: 'wolf', x, z }]);
        life.emit('scatter', [pod, serpent]);
        const outOfRange = calls.length;
        pod.x = x+18; pod.y = fish.y = serpent.y = me.y;
        life.emit('scatter', [pod, serpent]);
        const stories = () => d.living.stories.filter(s => s.title === 'Something below stirs').length;
        const rise = () => {
          const hunt = life.emit('seahunt', [pod, fish]);
          const ball = life.emit('baitball', [fish, pod], {cause: hunt});
          const frenzy = life.emit('frenzy', [pod], {cause: ball});
          life.emit('rise', [serpent, pod], {cause: frenzy});
        };
        const before = stories();
        rise();
        const behind = stories();
        serpent.x = x-4; serpent.z = z-22;
        rise();
        return {outOfRange, calls, behind: behind-before, seen: stories()-behind};
      } finally { d.audio.event = original; }
    })()`);
    assert.equal(encounter.outOfRange, 0, 'shore voices and a surface pod outside 3D range stay quiet');
    assert.ok(encounter.calls.find((c) => c.name === 'chitter')?.pan > 0.85, 'pod audible to starboard');
    assert.ok(encounter.calls.find((c) => c.name === 'serpent')?.pan < -0.55, 'serpent audible to port');
    assert.equal(encounter.behind, 0, 'an unseen rise stays out of the journal');
    assert.equal(encounter.seen, 1, 'a witnessed marine hunt enters the journal');
    assert.deepEqual(
      logs.filter((line) => /^(exception|error):/.test(line)),
      [],
    );
    console.log(
      'Heard the moving echo and recorded the oarfish at',
      observed.entry.depth,
      'm, with a behind-camera control.',
    );
    console.log('Swam into', sounding.site.name, 'above a', Math.round(-sounding.floor), 'm floor.');
    console.log(
      'Underwater pod and serpent calls had distinct bearings. Only the visible encounter was journaled.',
    );
  });
} finally {
  await server.close();
}
