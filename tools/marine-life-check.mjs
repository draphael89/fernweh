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
  });
} finally {
  await server.close();
}
