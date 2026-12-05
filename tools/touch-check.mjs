// Two real contacts through Chromium's input pipeline, with a deterministic simulation clock.
//   node tools/touch-check.mjs
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 390, height: 844 }, async ({ send, evaluate, waitFor, logs }) => {
    const resize = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    const contact = (x, y, id = 1) => ({ x, y, id });
    const touch = async (type, ...touchPoints) => {
      await send('Input.dispatchTouchEvent', { type, touchPoints });
      // Chromium can coalesce moves until its next animation frame.
      if (type === 'touchMove') await evaluate('new Promise(requestAnimationFrame)');
    };
    const target = selector => evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      if (!r.width || !el.contains(document.elementFromPoint(x, y))) throw Error('Unreachable ' + el.textContent);
      return { x, y, id: 2 };
    })()`);
    const tap = async selector => {
      await touch('touchStart', await target(selector));
      await touch('touchEnd');
    };
    const step = n => evaluate(`__fernweh.step(${n})`);
    const on = expr => evaluate('__fernweh.debug.' + expr);

    await resize(390, 844);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Page.navigate', { url: server.url + '?seed=42&mode=title&paused=1&quality=.25' });
    await waitFor('window.__fernweh?.ready', 'world');
    await tap('#begin');
    assert.equal(await evaluate('__fernweh.info().mode'), 'fly');
    assert.equal(await evaluate('!!document.pointerLockElement'), false);

    const bank = contact(101, 609);
    await touch('touchStart', contact(68, 640));
    await touch('touchMove', bank);
    await touch('touchStart', bank, await target('[data-action="flap"]'));
    await step(1);
    const response = await evaluate('(({ roll, flapEffort }) => ({ roll, flapEffort }))(__fernweh.debug.flight.state)');
    assert(response.roll > 0 && response.flapEffort > 0, 'bank and wingbeat should respond on the next tick');
    await touch('touchCancel');
    await step(1);
    assert(await on('flight.state.flapEffort') < response.flapEffort);
    assert(await on('flight.state.roll') < response.roll);

    // Stage the horse near a real stone. All riding, reading and takeoff below use native touch.
    await evaluate(`(() => {
      const s = __fernweh.debug.mystery.sites.stones.find(s => s.id === 'shome');
      __fernweh.walk({ x: s.x + 3, z: s.z });
      __fernweh.step(1);
    })()`);
    const ground = () => evaluate('(({ x, z, yaw }) => ({ x, z, yaw }))(__fernweh.debug.traveller.body())');
    const before = await ground();
    const forward = contact(68, 586);
    await touch('touchStart', contact(68, 640));
    await touch('touchMove', forward);
    await touch('touchStart', forward, contact(250, 400, 2));
    await touch('touchMove', forward, contact(308, 396, 2));
    await step(25);
    const after = await ground();
    assert(Math.hypot(before.x - after.x, before.z - after.z) > 0.1 && after.yaw - before.yaw > 0.2);
    await touch('touchCancel');
    await tap('[data-action="rollRight"]');
    await step(1);
    assert.equal(await on('mystery.read.length'), 1);
    await tap('[data-sheet="journal"]');
    assert.equal(await evaluate('document.querySelector("#journal").hidden'), false);
    await tap('#journal [data-close]');
    await tap('[data-action="transform"]');
    await step(1);
    assert.equal(await on('traveller.form'), 'bird');

    await resize(844, 390);
    for (const selector of ['[data-sheet="help"]', '[data-sheet="journal"]', '[data-action="flap"]', '[data-action="dive"]', '[data-action="transform"]']) {
      await target(selector);
      assert(await evaluate(`document.querySelector(${JSON.stringify(selector)}).offsetHeight >= 44`));
    }
    assert.deepEqual(logs.filter(line => /^(exception|error)/.test(line)), []);
    console.log('Passed two-finger flight and riding, cancellation, stone reading, journal, takeoff and landscape targets.');
  });
} finally {
  await server.close();
}
