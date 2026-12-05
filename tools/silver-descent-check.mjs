// A native title entry and a keyboard descent through both reef discoveries.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

function countSchoolPixels() {
  const game = window.__fernweh, { renderer } = game.debug;
  const pass = renderer.undersea.silverDescent, draw = pass.draw, drawFins = pass.drawFins;
  const { gl, width, height } = renderer;
  function picture(enabled) {
    pass.draw = enabled ? draw : () => {};
    pass.drawFins = enabled ? drawFins : () => {};
    renderer.frameCount = 39;
    renderer.resetHistory();
    game.capture(1);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  }
  try {
    const empty = picture(false), school = picture(true);
    let visible = 0;
    for (let i = 0; i < school.length; i += 4) {
      if (Math.max(Math.abs(school[i] - empty[i]), Math.abs(school[i + 1] - empty[i + 1]),
                   Math.abs(school[i + 2] - empty[i + 2])) > 10) visible++;
    }
    return { visible, lods: pass.batches.map(batch => batch.count), error: gl.getError() };
  } finally {
    pass.draw = draw;
    pass.drawFins = drawFins;
  }
}

async function inspectPassage() {
  const { land, renderer } = window.__fernweh.debug;
  const channel = renderer.undersea.silverDescent.nearby.find(entry => entry.home);
  const { seaObstacleAt } = await import('/src/world/sea-sites.js');
  const { silverFishPose } = await import('/src/world/silver-descent.js');
  const { path, length, ranks } = channel;
  const at = 4 * Math.floor(length / 3), pos = Array.from(path.slice(at, at + 3));
  const v = pos.map((n, axis) => path[at + 4 + axis] - n);
  const forward = v.map(n => n / Math.hypot(...v));
  const swimmer = { pos, forward, speed: 55 }, quiet = { pos: [900, 0, 900], forward, speed: 0 };
  const rest = new Float32Array(8), escape = new Float32Array(8);
  // The swimmer is now in the vault. Its local rock collider and this exact 2 m
  // terrain patch describe the gallery a player sees up close.
  const floor = land.readBedPatch(-26, -83);
  let closestFloor = Infinity, blocked = 0, nearby = 0, cleared = 0, distantChanges = 0;
  for (const time of [0, 3.8, 19.7]) for (const rank of ranks) {
    silverFishPose(channel, rank, time, quiet, rest);
    silverFishPose(channel, rank, time, swimmer, escape);
    if (rest[3] < 0.2) continue;
    const before = Math.hypot(...pos.map((n, i) => n - rest[i]));
    if (before < 3) {
      nearby++;
      if (Math.hypot(...pos.map((n, i) => n - escape[i])) >= 3) cleared++;
    }
    if (before > 35 && rest.some((n, i) => n !== escape[i])) distantChanges++;
    for (const fish of [rest, escape]) {
      const [x, y, z] = fish;
      closestFloor = Math.min(closestFloor, y - floor(x, z));
      if ((seaObstacleAt(land.seed, x, y, z, land)?.depth ?? 0) > 0.65) blocked++;
    }
  }
  return { closestFloor, blocked, nearby, cleared, distantChanges };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?mode=title&seed=42&quality=1&paused=1' });
    await waitFor('window.__fernweh?.ready', 'title');
    const requests = () => evaluate("performance.getEntriesByType('resource').filter(e => new URL(e.name).pathname.endsWith('/hatchetfish.bin')).length");
    assert.equal(await requests(), 0, 'the title flight should not fetch the fish');
    const button = await evaluate(`window.game = __fernweh; game.setTime(14);
      const rect = document.getElementById('sea').getBoundingClientRect();
      ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })`);
    for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, ...button, button: 'left', clickCount: 1 });
    assert.equal(await evaluate('game.info().form'), 'dolphin');
    await evaluate('game.step(1); Promise.all([game.debug.renderer.undersea.silverDescent.ready, game.debug.renderer.undersea.kelp.ready]).then(() => true)');
    let held = [];
    async function swim(ticks, ...keys) {
      for (const key of new Set([...held, ...keys])) {
        if (held.includes(key) === keys.includes(key)) continue;
        await send('Input.dispatchKeyEvent', {
          type: keys.includes(key) ? 'keyDown' : 'keyUp', key,
          code: key === 'Shift' ? 'ShiftLeft' : 'Key' + key.toUpperCase(),
          windowsVirtualKeyCode: key === 'Shift' ? 16 : key.toUpperCase().charCodeAt(0),
        });
      }
      held = keys;
      await evaluate(`game.step(${ticks}); true`);
    }
    const check = () => evaluate(`(${countSchoolPixels.toString()})()`);
    await swim(410);
    const distant = await check();
    assert.ok(distant.visible > 120 && distant.lods[1] > 0, 'silver fish should be visible from the gate');
    await swim(90, 'Shift');
    const crossing = await check();
    assert.ok(crossing.visible > 1400 && crossing.lods[0] > 0, 'individual fish should cross the shelf lip');
    await swim(24, 'a', 's');
    await swim(76, 's');
    await swim(39, 'a', 's');
    await swim(156, 's');
    await swim(64, 'd');
    await swim(137);
    const vault = await check(), info = await evaluate('game.info()');
    assert.ok(info.found.includes('sea-0.0') && info.found.includes('sea-home-fossil'));
    assert.ok(info.depth > 95 && vault.visible > 1400, 'fish should remain in view beneath the vault');
    assert.deepEqual([distant.error, crossing.error, vault.error], [0, 0, 0]);
    const path = await evaluate(`(${inspectPassage.toString()})()`);
    assert.equal(path.blocked, 0, 'fish must clear the fossil ribs');
    assert.ok(path.closestFloor > 1, 'fish must clear the actual sloping bed');
    assert.ok(path.nearby > 20 && path.cleared === path.nearby, 'the school must open for an approaching dolphin');
    assert.equal(path.distantChanges, 0);
    assert.equal(await requests(), 1);
    assert.deepEqual(logs.filter(l => /^(error|exception):/.test(l)), []);
    console.log(`School pixels at gate, lip and vault: ${[distant, crossing, vault].map(f => f.visible).join(' / ')}. ` +
      `Reached ${info.depth} m. ${path.cleared} fish samples cleared the swimmer; minimum bed clearance ${path.closestFloor.toFixed(1)} m.`);
  });
} finally {
  await server.close();
}
