// Exercise the title entry, a continuous dive and the way back using the game's actual keys.
import assert from 'node:assert/strict';
import { startServer } from './serve.mjs';
import { withPage } from './browser.mjs';

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    await send('Page.navigate', { url: server.url + '?paused=1&mode=title&calm=1' });
    await waitFor('window.__fernweh?.ready', 'title');
    const key = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code });
    const tap = async (code) => {
      await key(code, true);
      await key(code, false);
    };
    const step = async (ticks) => evaluate(`(__fernweh.step(${ticks}), __fernweh.info())`);
    const clearance = () => evaluate(`(() => {
      const { camera, traveller, land, renderer } = __fernweh.debug;
      const b = traveller.body(), eye = camera.sample(1).pos;
      return { body: b.y - land.heightAt(b.x,b.z), eye: eye[1] - land.heightAt(eye[0],eye[2]),
        eyeDepth: -eye[1], graphics: renderer.gl.getError() };
    })()`);
    // Activate the same title button a keyboard player can reach with Tab.
    await evaluate("document.getElementById('sea').focus()");
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 36, text: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
    let b = await step(3);
    assert.equal(b.form, 'dolphin');
    assert.ok(b.depth >= 5 && b.depth <= 25);
    const entry = await clearance();
    assert.ok(entry.eyeDepth > 0 && entry.eye > 0);
    assert.equal(entry.graphics, 0);
    console.log('Entered the reef from the title at', b.depth, 'm');

    await key('KeyR', true);
    await step(1);
    await key('KeyR', false);
    await step(120);
    assert.match(await evaluate("document.getElementById('toast').textContent"), /hollow arch/i);
    b = await step(304);
    assert.ok(b.found.includes('sea-0.0'), 'swimming up to the reef arch writes it in the journal');
    await key('ShiftLeft', true);
    b = await step(92);
    assert.ok(b.speed > 55, 'the dolphin accelerates from cruising speed');
    await key('KeyS', true);
    let deepest = 0;
    for (let i = 0; i < 15; i++) {
      b = await step(80);
      deepest = Math.max(deepest, b.depth);
      const gap = await clearance();
      assert.equal(b.form, 'dolphin');
      assert.ok(gap.body >= 0.4 && gap.eye >= 0.12 && gap.eyeDepth > 0, JSON.stringify(gap));
      assert.equal(gap.graphics, 0);
    }
    assert.ok(deepest >= 190, `the dive reached ${deepest} m`);
    await key('KeyS', false);
    await key('ShiftLeft', false);
    await tap('KeyJ');
    const journal = await evaluate("document.getElementById('journal').innerText");
    assert.match(journal, /Gorgonian Gate/);
    assert.match(journal, /deepest dive/);
    await tap('KeyJ');
    console.log('Swam through the gate and reached', deepest, 'm');

    await tap('KeyF');
    for (let i = 0; i < 25 && b.form === 'dolphin'; i++) b = await step(80);
    assert.equal(b.form, 'bird', 'F brings a swimmer back through the waterline');
    assert.equal(await evaluate('__fernweh.debug.renderer.gl.getError()'), 0);
    console.log('Breached into flight');
    // Starting again over the home reef tests ordinary bird entry without the title shortcut.
    await evaluate('__fernweh.teleport({x:10,y:30,z:48,yaw:-0.21,pitch:-0.48,speed:38})');
    await key('ShiftLeft', true);
    await key('KeyS', true);
    b = await step(175);
    await key('KeyS', false);
    await key('ShiftLeft', false);
    assert.equal(b.form, 'dolphin', 'a diving bird changes shape at the waterline');
    assert.ok(b.depth > 1);
    assert.deepEqual(logs.filter((line) => /^(exception|error):/.test(line)), []);
    console.log('Re-entered from flight without page errors');
  });
} finally {
  await server.close();
}
