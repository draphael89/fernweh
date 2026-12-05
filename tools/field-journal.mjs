// Regress the player-facing entrance and journal using the title button and actual key events.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?seed=42&mode=title&paused=1' });
    await waitFor('window.__fernweh?.ready', 'title ready');
    const state = () => evaluate(`(() => {
      const d = __fernweh.debug;
      return { body: d.traveller.body().pos, hours: d.clock.hours, animals: d.living.life.time };
    })()`);
    const key = async (code) => {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, code, key: code.slice(3).toLowerCase() });
    };
    const first = await state();
    await evaluate('__fernweh.tick(7200); true');
    assert.deepEqual(await state(), first, 'waiting on title spent game time');
    const button = await evaluate(`(() => { const r = document.querySelector('#begin').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: button[0], y: button[1], button: 'left', clickCount: 1 });
    }
    await waitFor("__fernweh.info().mode === 'fly'", 'Take wing');
    const aim = await evaluate(`(() => {
      const d = __fernweh.debug, b = d.traveller.body(), a = d.wonders.list.find(w => w.id === 'home-arch');
      const dx = a.pos[0] - b.x, dz = a.pos[2] - b.z;
      return { range: Math.hypot(dx, dz), offset: Math.cos(b.yaw - Math.atan2(dx, -dz)) };
    })()`);
    assert.ok(aim.range < 1150 && aim.offset > 0.98, 'the arch fell outside the opening composition');
    await evaluate('__fernweh.step(60); true');
    await key('KeyJ');
    await waitFor("!document.querySelector('#journal').hidden", 'journal open');
    const opened = await state();
    await key('KeyF');
    await evaluate('__fernweh.tick(1200); true');
    assert.deepEqual(await state(), opened, 'reading advanced the world');
    await key('KeyJ');
    await evaluate('__fernweh.step(20); true');
    assert.equal(await evaluate('__fernweh.info().form'), 'bird');
    assert.notDeepEqual((await state()).body, opened.body, 'closing the journal failed to resume flight');
    const gulls = await evaluate(`(() => {
      const f = __fernweh, d = f.debug;
      f.teleport({ x: 1738, y: 78, z: 5630, yaw: Math.PI });
      f.tick(240);
      return d.calls.signs(d.traveller.body().pos).filter(s => s.type === 'gull').map(s => ({ y: s.y, ground: d.land.surfaceAt(s.x, s.z), amount: s.amount }));
    })()`);
    assert.equal(gulls.length, 2, 'the windward climb has no pair of gliding birds');
    for (const bird of gulls) assert.ok(bird.y > bird.ground && bird.amount > 0);
    assert.deepEqual(logs.filter(l => /^(error|exception)/.test(l)), []);
    console.log('Pass: 60 seconds on the title preserves the departure, Take wing frames the arch, the journal suspends flight and ecology, and both ridge birds ride above ground.');
  });
  // The fixed-quality journey intentionally skips adaptation. Feed slow presentation times
  // to the live loop and verify it uses both meadow settings before the canvas resizes.
  await withPage({ width: 640, height: 360 }, async ({ send, evaluate, waitFor }) => {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const pending = [];
      let time = 5000;
      window.requestAnimationFrame = (callback) => pending.push(callback);
      window.nextFrame = (delta) => {
        time += delta;
        for (const callback of pending.splice(0)) callback(time);
      };
    ` });
    await send('Page.navigate', { url: server.url + '?seed=42&mode=fly' });
    await waitFor('window.__fernweh?.ready', 'live meadow');
    const windows = await evaluate(`(() => {
      const f = __fernweh, windows = [];
      f.walk({ x: 174, z: 5683, heading: 1.26 });
      f.capture(5); f.pause(false);
      for (let i = 0; i < 240; i++) {
        nextFrame(26);
        if (i % 80 === 79) windows.push([f.debug.plants.grassTarget, f.info().quality]);
      }
      return windows;
    })()`);
    assert.ok(windows[0][0] < 1 && windows[0][1] === 1);
    assert.ok(windows[1][0] < windows[0][0] && windows[1][1] === 1);
    assert.ok(windows[2][1] < 1);
    console.log('Pass: slow meadow frames reduce middle-distance grass twice before canvas resolution.');
  });
} finally {
  await server.close();
}
