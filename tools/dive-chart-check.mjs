// Exercise the journal from the title, and compare its contour samples with the terrain generator.
import assert from 'node:assert/strict';
import { withPage } from './browser.mjs';
import { startServer } from './serve.mjs';

async function checkSurvey(x, z) {
  const land = window.__fernweh.debug.land, gl = land.gl;
  const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
  const viewport = [...gl.getParameter(gl.VIEWPORT)];
  const map = land.surveySeabed(x, z);
  const restored = read === gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) && draw === gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
    && viewport.every((v, i) => v === gl.getParameter(gl.VIEWPORT)[i]);
  const cells = [[0,0],[40,0],[80,0],[0,40],[40,40],[80,40],[0,80],[40,80],[80,80]];
  const coords = cells.map(([i,j]) => [map.left + map.step * i, map.top + map.step * j]);
  const reference = land.query(coords, map.step);
  const error = Math.max(...cells.map(([i,j], n) =>
    Math.abs(map.elevations[j * map.size + i] - (reference[n].h - land.cutAt(...coords[n])))));
  return { error, restored, centerOffset: Math.hypot(coords[4][0] - x, coords[4][1] - z), span: map.step * (map.size - 1), graphics: gl.getError() };
}

const server = await startServer({ quiet: true });
try {
  await withPage({ width: 900, height: 650 }, async ({ send, evaluate, waitFor, logs }) => {
    const key = (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code });
    const tap = async (code) => { await key(code, true); await key(code, false); };
    const advance = (n) => evaluate(`(__fernweh.step(${n}),true)`);
    const chart = () => evaluate("document.getElementById('chart').getAttribute('aria-label')");
    const profile = () => evaluate("document.getElementById('profile').getAttribute('aria-label')");
    await send('Page.navigate', { url: server.url + '?paused=1&mode=title&quality=1&seed=42' });
    await waitFor('window.__fernweh?.ready', 'game');
    await evaluate("document.getElementById('sea').click();true");
    await advance(3);
    for (const [x,z] of [[10,48],[-18000.7,19500.25]]) {
      const result = await evaluate('(' + checkSurvey.toString() + ')(' + [x,z].join(',') + ')');
      assert.ok(result.error < 0.01 && result.centerOffset < 12, JSON.stringify(result));
      assert.equal(result.span, 1280);
      assert.equal(result.restored, true);
      assert.equal(result.graphics, 0);
    }
    await key('KeyR', true); await advance(1); await key('KeyR', false);
    await advance(120);
    await tap('KeyJ');
    assert.match(await chart(), /Radius 640 metres.*Echo\./);
    assert.match(await profile(), /400 metres.*\d+ m beneath you/);
    const entryPose = await evaluate('__fernweh.debug.traveller.body().pos');
    await advance(720);
    assert.deepEqual(await evaluate('__fernweh.debug.traveller.body().pos'), entryPose);
    await tap('ArrowRight');
    assert.match(await chart(), /^World chart/);
    assert.equal(await evaluate("document.querySelector('.soundings').hidden"), true);
    await tap('ArrowLeft');
    assert.match(await chart(), /^Seabed chart/);
    await tap('KeyJ');
    await advance(304);
    await tap('KeyJ');
    assert.match(await chart(), /The Gorgonian Gate/);
    assert.doesNotMatch(await chart(), /Echo\./);
    await tap('KeyJ');
    await tap('KeyF');
    for (let i = 0; i < 20 && await evaluate("__fernweh.info().form === 'dolphin'"); i++) await advance(80);
    assert.equal(await evaluate('__fernweh.info().form'), 'bird');
    await tap('KeyJ');
    assert.match(await chart(), /^World chart/);
    assert.equal(await evaluate("document.querySelector('.chart-selector').hidden"), true);
    // The 16 m contour grid interpolated across a sharp rib on this bearing,
    // predicting 149 m at a point where the actual collision floor is 83 m deep.
    await send('Page.navigate', { url: server.url + '?paused=1&mode=fly&quality=1&seed=913' });
    await waitFor('window.__fernweh?.ready', 'offshore canyon');
    const rib = await evaluate(`(() => {
      const f = __fernweh, { land } = f.debug, x = -9079.75, z = 983.25;
      f.teleport({x, y:30, z});
      const { profile } = land.surveySeabed(x, z, 0);
      let error = 0;
      for (let i = 0; i <= 400; i += 40) {
        land.fine.update(x, z-i, true);
        error = Math.max(error, Math.abs(profile[i / 2] - Math.max(0, -land.heightAt(x,z-i))));
      }
      return { error, forecast: profile.at(-1), gl: land.gl.getError() };
    })()`);
    assert.ok(rib.error < 0.01 && rib.forecast > 82 && rib.forecast < 84, JSON.stringify(rib));
    assert.equal(rib.gl, 0);
    assert.deepEqual(logs.filter(line => /^(exception|error):/.test(line)), []);
    console.log('Resident and remote terrain samples match. The journal charts a sounding, records the discovered gate, switches scales with the keyboard and returns to the world chart in flight.');
  });
} finally {
  await server.close();
}
