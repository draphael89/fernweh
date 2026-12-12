// Enter through the public title, compare the same glide with and without the
// landmark framing, and turn away using the player's controls.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    async function fly(query, turn, { width = 960, height = 540, cycles = 0 } = {}) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url: server.url + '?seed=42&roam=1&mode=title&paused=1&quality=1' + query });
      await waitFor('window.__fernweh?.ready', 'title');
      return evaluate(`(() => {
        const f = __fernweh, { camera, traveller } = f.debug;
        document.querySelector('#begin').click();
        for (let i = 0; i < ${cycles}; i++) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' }));
        const record = () => {
          const c = camera.sample(1), b = traveller.body();
          const p = b.pos.map((v,i) => v-c.pos[i]);
          const dot = (a,b) => a.reduce((s,v,i) => s+v*b[i],0);
          return { mode: camera.mode, pos: [...b.pos], fov: c.fov * 180 / Math.PI,
            birdX: dot(p,c.right) / (dot(p,c.forward)*Math.tan(c.fov/2)*(innerWidth/innerHeight)) };
        };
        f.step(3); const start = record();
        f.step(1137); const approach = record();
        if (${turn}) f.input.hold('right');
        f.step(120); const end = record();
        return { start, approach, end };
      })()`);
    }
    const full = await fly('', true), control = await fly('&reveal=0', true), calm = await fly('&calm=1', false);
    assert.deepEqual(full.end.pos, control.end.pos, 'the camera moved the bird');
    assert.ok(Math.abs(full.start.fov - control.start.fov) < 0.05, 'arrival skipped the establishing view');
    assert.ok(full.approach.fov >= 43 && full.approach.fov < 46, 'approach lens');
    assert.ok(full.approach.birdX < -0.18 && full.approach.birdX > -0.48, 'wingspan moved out of the composition');
    assert.ok(control.approach.fov - full.approach.fov > 9, 'release control has the same lens');
    assert.ok(Math.abs(calm.approach.fov - control.approach.fov) < 0.2, 'reduced-motion lens');
    assert.ok(Math.abs(full.end.fov - control.end.fov) < 2, 'steering kept the tighter lens');
    const portrait = await fly('', false, { width: 540, height: 960 });
    assert.ok(Math.abs(portrait.approach.fov - control.approach.fov) < 0.2, 'portrait camera narrowed');
    const wide = await fly('', false, { cycles: 2 });
    assert.equal(wide.approach.mode, 'wide');
    assert.ok(Math.abs(wide.approach.fov - control.approach.fov) < 0.2, 'manual wide camera narrowed');
    assert.deepEqual(logs.filter(line => /^(exception|error):/.test(line)), []);
    console.log(JSON.stringify({ full, control, calm, portrait, wide }));
  });
} finally { await server.close(); }
