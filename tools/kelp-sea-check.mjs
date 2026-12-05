// Swim from the public reef entry. Isolate each new draw pass in the same follow-camera image.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

function comparePass(effect) {
  const game = window.__fernweh, { renderer } = game.debug;
  const { gl, width, height } = renderer;
  const pass = effect === 'forest' ? renderer.undersea.kelp : renderer.dolphinWake.bloom;
  const draw = pass.draw;
  function picture(fn) {
    pass.draw = fn;
    renderer.frameCount = 39;
    renderer.resetHistory();
    game.capture(1);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const rgba = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return rgba;
  }
  try {
    const before = picture(() => {}), after = picture(draw);
    let visible = 0, luminous = 0;
    for (let i = 0; i < after.length; i += 4) {
      const dr = after[i] - before[i], dg = after[i + 1] - before[i + 1], db = after[i + 2] - before[i + 2];
      if (Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db)) > 8) visible++;
      if (db > 24 && db > dr * 2) luminous++;
    }
    return { visible, luminous, pixels: width * height, glError: gl.getError() };
  } finally {
    pass.draw = draw;
  }
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?mode=title&paused=1&seed=42&quality=1' });
    await waitFor('window.__fernweh?.ready', 'title');
    const kelpRequests = () => evaluate(`performance.getEntriesByType('resource')
      .filter(entry => new URL(entry.name).pathname.endsWith('/giant-kelp.bin')).length`);
    assert.equal(await kelpRequests(), 0, 'the title flight should not fetch underwater geometry');
    const button = await evaluate(`window.game = __fernweh;
      const rect = document.getElementById('sea').getBoundingClientRect();
      ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })`);
    for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, ...button, button: 'left', clickCount: 1 });
    assert.equal(await evaluate('game.info().form'), 'dolphin');
    await evaluate('game.step(1);game.debug.renderer.undersea.kelp.ready.then(() => true)');
    assert.equal(await kelpRequests(), 1, 'the sea entry must fetch the forest once');
    const check = async name => {
      const result = await evaluate(`(${comparePass.toString()})(${JSON.stringify(name)})`);
      assert.equal(result.glError, 0);
      return result;
    };

    await evaluate('game.setTime(14);game.step(155);true');
    const kelp = await check('forest');
    assert.ok(kelp.visible > kelp.pixels * .035, 'the entry view must show the kelp banks');
    await evaluate('game.setTime(.5);game.step(150);true');
    const night = await check('wake');
    assert.ok(night.luminous > 100, 'the ordinary coasting dolphin must disturb visible blue plankton');
    await evaluate('game.setTime(14);true');
    const day = await check('wake');
    assert.equal(day.visible, 0, 'the same stored wake should cease glowing in daylight');
    const result = await evaluate('game.step(400);game.info()');
    assert.ok(result.found.includes('sea-0.0'), 'the lane must lead through the reef discovery');
    assert.ok(result.depth > 5 && result.body[2] < -10);
    assert.deepEqual(logs.filter(line => /^(error|exception):/.test(line)), []);
    console.log(`Forest changed ${(100 * kelp.visible / kelp.pixels).toFixed(1)}% of the entry view. ` +
      `Wake lit ${night.luminous} blue pixels at night and changed ${day.visible} in daylight. ` +
      `The dolphin found the gate at ${result.depth} m depth.`);
  });
} finally {
  await server.close();
}
