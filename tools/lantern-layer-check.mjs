// Play through the public reef at dusk. Isolate actual fish pixels in the stock
// chase view, then sound the shoal and open its temporary mark in the journal.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

function fishPixels() {
  const { renderer } = window.__fernweh.debug;
  const { gl, width, height, undersea } = renderer;
  const art = undersea.lanternfish;
  const models = [undersea.groups.lanternfish.model, undersea.groups.lanternfishFar.model];
  const original = models.map(model => model.draw), fins = art.drawFins;
  function restore() {
    models.forEach((model, i) => { model.draw = original[i]; });
    art.drawFins = fins;
  }
  function picture() {
    renderer.frameCount = 64;
    renderer.resetHistory();
    window.__fernweh.step(0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const rgba = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    return rgba;
  }
  try {
    for (const model of models) model.draw = () => {};
    art.drawFins = () => {};
    const off = picture();
    restore();
    const on = picture();
    let visible = 0;
    for (let i = 0; i < on.length; i += 4) {
      const delta = Math.max(Math.abs(on[i] - off[i]), Math.abs(on[i+1] - off[i+1]), Math.abs(on[i+2] - off[i+2]));
      if (delta > 10) visible++;
    }
    return { visible, active: art.active, glError: gl.getError() };
  } finally {
    restore();
  }
}


function inspectNightFins() {
  const game = window.__fernweh, { renderer } = game.debug;
  const { gl, width, height } = renderer;
  const { fb } = renderer.post.scene.target;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
  const type = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE);
  const half = type === gl.HALF_FLOAT;
  const hdr = half ? new Uint16Array(width * height * 4) : new Float32Array(width * height * 4);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  let affected = 0;
  // A single nonfinite fin fragment can contaminate the entire bloom pyramid.
  // Catch it in the HDR scene before the final pass converts it into black.
  for (let frame = 0; frame < 78; frame++) {
    game.step(4);
    if (frame < 32 || frame % 2) continue;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    gl.readPixels(0, 0, width, height, gl.RGBA, type, hdr);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    if (half ? hdr.some(n => (n & 0x7c00) === 0x7c00) : hdr.some(n => !Number.isFinite(n))) affected++;
  }
  return { affected, floating: half || type === gl.FLOAT, active: renderer.undersea.lanternfish.active, error: gl.getError() };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 960, height: 540 }, async ({ send, evaluate, waitFor, logs }) => {
    async function key(code, pressed) {
      await send('Input.dispatchKeyEvent', { type: pressed ? 'keyDown' : 'keyUp', code });
    }
    async function tap(code) { await key(code, true); await key(code, false); }
    const swim = ticks => evaluate(`game.step(${ticks}); true`);
    const view = () => evaluate(`(${fishPixels.toString()})()`);
    await send('Page.navigate', { url: server.url + '?seed=42&mode=title&time=19.3&quality=1&paused=1' });
    await waitFor('window.__fernweh?.ready', 'coast');
    const button = await evaluate(`window.game = __fernweh; window.returns = [];
      const audio = game.debug.audio, original = audio.event.bind(audio);
      audio.event = (name, data) => {
        if (name === 'dolphinEcho') returns.push(data);
        return original(name, data);
      };
      const r = document.querySelector('#sea').getBoundingClientRect();
      ({ x: r.x+r.width/2, y: r.y+r.height/2 })`);
    for (const type of ['mousePressed','mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, ...button, button: 'left', clickCount: 1 });
    await swim(601);
    await evaluate('Promise.all([game.debug.renderer.undersea.kelp.ready,game.debug.renderer.undersea.lanternfish.ready]).then(() => true)');
    await key('ShiftLeft', true); await swim(85); await key('ShiftLeft', false);
    await swim(35);
    await key('KeyS', true); await swim(90); await key('KeyS', false);
    await swim(140);
    const lip = await view();
    // The school actually answers the R button on the same course in the film.
    await swim(29);
    await key('KeyR', true); await swim(1); await key('KeyR', false);
    await swim(80);
    const middle = await view(), echo = await evaluate('returns.at(-1)');
    assert.equal(echo?.kind, 'lanternfish', JSON.stringify(echo));
    assert.ok(echo.taps.length >= 2 && echo.taps.length <= 7 && echo.taps.at(-1) > echo.taps[0]);
    assert.match(await evaluate("document.querySelector('#toast').textContent"), /A shoal in midwater/);
    await tap('KeyJ');
    assert.match(await evaluate("document.querySelector('#chart').getAttribute('aria-label')"), /Moving shoal/);
    await tap('KeyJ');
    await swim(140);
    const outer = await view(), info = await evaluate('game.info()');
    assert.ok(info.form === 'dolphin' && info.depth > 46 && info.depth < 55 && info.body[2] < -185);
    assert.ok(!info.found.includes(echo.target.id), 'a moving school must stay out of the landmark collection');
    // Same camera, same school clock and terrain. In daylight the animals sink
    // out of the shallow dusk path. A normal second dive should meet them again.
    await evaluate('game.setTime(14)');
    const day = await view();
    await key('KeyS', true); await key('ShiftLeft', true); await swim(180);
    await key('KeyS', false); await key('ShiftLeft', false);
    await swim(75);
    const deep = await view(), deepInfo = await evaluate('game.info()');
    console.log('Dusk school pixels, daylight at the same pose, and deep daylight:',
      [lip, middle, outer, day, deep].map(row => row.visible), 'deep', deepInfo.depth, 'm');
    console.log(echo.text, echo.taps.map(t => Math.round(t*1000)), 'ms');
    assert.ok([lip, middle, outer, day, deep].every(row => row.active && row.glError === 0));
    assert.ok([lip, middle, outer].every(row => row.visible > 700), 'the band should stay in view for 65 m past the vault');
    assert.ok(day.visible * 4 < outer.visible && deep.visible > 400 && deepInfo.depth > 125);
    await send('Page.navigate', { url: server.url + '?seed=42&mode=title&time=22&quality=1&paused=1' });
    await waitFor('window.__fernweh?.ready && __fernweh.info().hours === 22', 'night coast');
    await evaluate(`document.getElementById('sea').click(); __fernweh.step(900);
      Promise.all([__fernweh.debug.renderer.undersea.kelp.ready, __fernweh.debug.renderer.undersea.lanternfish.ready]).then(() => true)`);
    const fins = await evaluate(`(${inspectNightFins.toString()})()`);
    assert.deepEqual(fins, { affected: 0, floating: true, active: true, error: 0 });
    assert.deepEqual(logs.filter(line => /^(error|exception):/.test(line)), []);
  });
} finally {
  await server.close();
}
